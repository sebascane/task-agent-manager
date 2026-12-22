import "server-only";
import { and, eq, inArray, isNull, notInArray, sql } from "drizzle-orm";
import { getDb, type Db } from "@/db";
import { projects, runs, secrets, settings, tasks, WORKING, type RunStatus } from "@/db/schema";
import { CENT, monthUsage } from "@/lib/budget";
import type { Tier } from "@/lib/estimate";
import { advance, type Notice } from "./advance";
import { anthropicProvider } from "./anthropic";
import { ProviderError, type AgentProvider } from "./provider";

const provider: AgentProvider = anthropicProvider;

/** Motivo por el que algo no se pudo hacer, escrito para la persona. */
export class RunError extends Error {}

const GONE = "Ese trabajo ya cambió de estado. Mirá cómo quedó y probá de nuevo.";
const UNREACHABLE = "No pude comunicarme con Anthropic. Probá de nuevo en un momento.";
const CONTINUE = "Seguí desde donde quedaste.";

type Tx = Pick<Db, "select" | "insert" | "update" | "delete" | "execute">;

/** De a una por vez: así dos pedidos simultáneos no apartan el mismo dinero. */
export async function exclusive<T>(action: (tx: Tx) => Promise<T>): Promise<T> {
  const db = await getDb();
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(7001)`);
    return action(tx);
  });
}

/** Comprueba que `cents` más entren en lo que queda del mes. */
async function checkRoom(tx: Tx, projectId: string, cents: number) {
  const usage = await monthUsage(tx);
  const [project] = await tx.select().from(projects).where(eq(projects.id, projectId));
  const [row] = await tx.select({ cap: settings.monthlyCapMicros }).from(settings);
  if (!project) throw new RunError("Ese proyecto ya no existe.");
  const used = (u: { spent: number; reserved: number }) => u.spent + u.reserved + cents * CENT;
  if (used(usage.of(projectId)) > project.budgetMicros) {
    throw new RunError(`Ese tope no entra en lo que le queda este mes a ${project.name}. Bajalo o ampliá el presupuesto.`);
  }
  if (row?.cap != null && used(usage.total) > row.cap) {
    throw new RunError("Ese tope no entra en tu máximo por mes. Bajalo o cambiá el máximo en Ajustes.");
  }
}

async function checkFree(tx: Tx) {
  const [busy] = await tx.select({ id: runs.id }).from(runs).where(inArray(runs.status, WORKING)).limit(1);
  if (busy) throw new RunError("Ya hay un agente trabajando. Por ahora trabaja uno a la vez.");
}

async function setStatus(id: string, from: RunStatus[], change: Partial<typeof runs.$inferInsert>, tx?: Tx) {
  const rows = await (tx ?? (await getDb()))
    .update(runs).set(change).where(and(eq(runs.id, id), inArray(runs.status, from))).returning();
  if (!rows[0]) throw new RunError(GONE);
  return rows[0];
}

const explain = (error: unknown) =>
  error instanceof ProviderError ? new RunError(error.message, { cause: error }) : null;

export async function startRun(input: { taskId: string; model: Tier; capCents: number; instructions: string }) {
  const { run, title, project } = await exclusive(async (tx) => {
    const [key] = await tx.select({ p: secrets.provider }).from(secrets).where(eq(secrets.provider, "anthropic"));
    if (!key) throw new RunError("Falta tu clave de Anthropic. Cargala en Ajustes.");
    const [task] = await tx
      .select({ id: tasks.id, title: tasks.title, projectId: tasks.projectId, project: projects.name })
      .from(tasks)
      .innerJoin(projects, eq(projects.id, tasks.projectId))
      .where(and(eq(tasks.id, input.taskId), eq(tasks.status, "pending"), isNull(tasks.deletedAt)));
    if (!task) throw new RunError("Esa tarea ya no está pendiente.");
    if (await hasCurrentRun(tx, eq(runs.taskId, task.id))) throw new RunError(GONE);
    await checkFree(tx);
    await checkRoom(tx, task.projectId, input.capCents);
    const [run] = await tx.insert(runs).values({ ...input, projectId: task.projectId, sentAt: new Date() }).returning();
    return { run, title: task.title, project: task.project };
  });

  const db = await getDb();
  const undo = () => db.delete(runs).where(and(eq(runs.id, run.id), eq(runs.status, "starting")));
  let sessionId: string;
  try {
    sessionId = await provider.open({ runId: run.id, title, tier: run.model, capCents: run.capCents });
    await db.update(runs).set({ sessionId, sentAt: new Date() }).where(eq(runs.id, run.id));
  } catch (error) {
    // Una sesión sin pedido no gasta: se puede volver a intentar sin riesgo.
    await undo();
    throw explain(error) ?? new RunError(UNREACHABLE, { cause: error });
  }
  try {
    const details = run.instructions ? `\n\nDetalles:\n${run.instructions}` : "";
    await provider.send(sessionId, `Proyecto: ${project}\n\nTarea: ${title}${details}`);
    await db.update(runs).set({ status: "running" }).where(and(eq(runs.id, run.id), eq(runs.status, "starting")));
  } catch (error) {
    const known = explain(error);
    // Si se cortó, quizás llegó: queda empezando y el seguimiento lo aclara.
    if (!known) return;
    await undo();
    throw known;
  }
}

export async function hasCurrentRun(tx: Tx, which: ReturnType<typeof eq>): Promise<boolean> {
  const rows = await tx
    .select({ id: runs.id }).from(runs)
    .where(and(which, notInArray(runs.status, ["approved", "discarded"]))).limit(1);
  return rows.length > 0;
}

export async function pauseRun(id: string) {
  const run = await setStatus(id, ["running"], { status: "pausing", sentAt: new Date() });
  try {
    await provider.interrupt(run.sessionId!);
  } catch (error) {
    await setStatus(id, ["pausing"], { status: "running" }).catch(() => {});
    throw explain(error) ?? new RunError(UNREACHABLE, { cause: error });
  }
}

/** Pone a trabajar de nuevo a un agente detenido. Si el proveedor lo rechaza, vuelve a como estaba. */
async function resume(
  id: string, from: "paused" | "capped", extraCents: number, action: (sessionId: string, capCents: number) => Promise<void>,
) {
  const { before, after } = await exclusive(async (tx) => {
    const [before] = await tx.select().from(runs).where(and(eq(runs.id, id), eq(runs.status, from)));
    if (!before?.sessionId || !before.projectId) throw new RunError(GONE);
    // El último pedido puede pasarse apenas: lo agregado se cuenta desde lo ya gastado.
    const capCents = extraCents ? Math.max(before.capCents, before.costCents) + extraCents : before.capCents;
    await checkFree(tx);
    await checkRoom(tx, before.projectId, capCents - Math.max(before.capCents, before.costCents));
    const after = await setStatus(
      id, [from],
      { status: "running", capCents, sentAt: new Date(), warnedAt: extraCents ? null : before.warnedAt },
      tx,
    );
    return { before, after };
  });
  try {
    await action(before.sessionId!, after.capCents);
  } catch (error) {
    const known = explain(error);
    if (!known) return; // Quizás llegó: el seguimiento lo aclara.
    await setStatus(id, ["running"], { status: from, capCents: before.capCents, warnedAt: before.warnedAt }).catch(() => {});
    throw known;
  }
}

export const continueRun = (id: string) =>
  resume(id, "paused", 0, (session) => provider.send(session, CONTINUE));

export const raiseRun = (id: string, extraCents: number) =>
  resume(id, "capped", extraCents, (session, cap) => provider.setCap(session, cap));

/** Deja de trabajar y pasa a revisar lo que haya. */
export async function finishRun(id: string) {
  await setStatus(id, ["paused", "capped"], { status: "review", endedAt: new Date() });
}

export async function decideRun(id: string, approve: boolean) {
  await exclusive(async (tx) => {
    const run = await setStatus(
      id, approve ? ["review"] : ["review", "error"],
      { status: approve ? "approved" : "discarded", decidedAt: new Date() }, tx,
    );
    if (approve && run.taskId) await tx.update(tasks).set({ status: "done" }).where(eq(tasks.id, run.taskId));
  });
}

const NOTICES: Record<Notice, (title: string) => string> = {
  warn: (t) => `Ya usó el 80 % del tope: ${t}`,
  capped: (t) => `Se detuvo al llegar a su tope: ${t}`,
  review: (t) => `Listo para revisar: ${t}`,
  error: (t) => `No pudo terminar: ${t}`,
};

/** Consulta al proveedor por los trabajos en marcha y guarda lo que cambió. */
export async function syncRuns() {
  const db = await getDb();
  const rows = await db
    .select({ run: runs, title: tasks.title })
    .from(runs)
    .leftJoin(tasks, eq(tasks.id, runs.taskId))
    .where(inArray(runs.status, WORKING));
  const notices: string[] = [];
  let changed = false;
  let problem: string | null = null;

  for (const { run, title } of rows) {
    try {
      const seen = run.sessionId
        ? await provider.follow(run.sessionId)
        : { state: "unsent" as const, costCents: 0, tokens: 0, message: null };
      const { change, notice } = advance(run, seen, new Date());
      if (!Object.keys(change).length) continue;
      // Si mientras tanto la persona pausó o siguió, este dato ya es viejo.
      const saved = await db
        .update(runs).set(change)
        .where(and(eq(runs.id, run.id), eq(runs.status, run.status), eq(runs.sentAt, run.sentAt)))
        .returning({ id: runs.id });
      if (!saved.length) continue;
      changed = true;
      if (notice) notices.push(NOTICES[notice](title ?? "tarea borrada"));
    } catch (error) {
      if (error instanceof ProviderError && error.missing) {
        await db
          .update(runs).set({ status: "error", error: error.message, endedAt: new Date() })
          .where(and(eq(runs.id, run.id), eq(runs.status, run.status)));
        changed = true;
      } else {
        problem = error instanceof ProviderError ? error.message : "No pude actualizar el gasto. Vuelvo a intentar.";
      }
    }
  }
  return { notices, changed, problem };
}

export async function runFiles(id: string) {
  const [run] = await (await getDb()).select({ sessionId: runs.sessionId }).from(runs).where(eq(runs.id, id));
  return run?.sessionId ? provider.files(run.sessionId) : [];
}

export const downloadFile = (fileId: string) => provider.download(fileId);
