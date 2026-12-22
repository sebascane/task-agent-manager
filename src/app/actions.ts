"use server";

import { and, eq, inArray, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db";
import { OPEN, projects, providerSetup, runs, secrets, settings, tasks } from "@/db/schema";
import {
  continueRun, decideRun, exclusive, finishRun, hasCurrentRun, pauseRun, raiseRun, RunError, startRun,
} from "@/lib/agents/runs";
import { createSession, destroySession, localAccessAllowed, requireUser } from "@/lib/auth";
import { CENT } from "@/lib/budget";
import { COLORS } from "@/lib/colors";
import { encrypt, MissingKeyError } from "@/lib/crypto";
import { isDay } from "@/lib/dates";
import { estimate, suggest, TIERS } from "@/lib/estimate";
import { CURRENCY_CODES, MICROS, parseAmount, toMicros, type Currency } from "@/lib/money";
import { getSettings, refreshRates, saveManualRate, setAutomaticRate } from "@/lib/rates";
import { MAX_LINES, MAX_TITLE, splitTasks } from "@/lib/tasks";

export type Result = { ok: true } | { ok: false; error: string };

const done = (): Result => {
  revalidatePath("/", "layout");
  return { ok: true };
};
const fail = (error: string): Result => ({ ok: false, error });
const INVALID = fail("No pude leer esos datos. Recargá la página y probá de nuevo.");

/** Ejecuta algo que puede no estar permitido y muestra el motivo. */
async function attempt(action: () => Promise<unknown>): Promise<Result> {
  try {
    await action();
  } catch (error) {
    if (!(error instanceof RunError)) throw error;
    revalidatePath("/", "layout");
    return fail(error.message);
  }
  return done();
}

const id = z.uuid();
const currency = z.enum(CURRENCY_CODES as [Currency, ...Currency[]]);

// Ingreso

export async function enterLocally() {
  if (!(await localAccessAllowed())) redirect("/ingresar");
  await createSession("local", true);
  redirect("/");
}

export async function signOut() {
  await destroySession();
  redirect("/ingresar");
}

// Tareas

export async function addTasks(input: { projectId: string; text: string }): Promise<Result> {
  await requireUser();
  const data = z.object({ projectId: id, text: z.string().max(50_000) }).safeParse(input);
  if (!data.success) return INVALID;
  const titles = splitTasks(data.data.text);
  if (!titles.length) return fail("Escribí al menos una tarea.");
  if (titles.length > MAX_LINES) return fail(`Podés agregar hasta ${MAX_LINES} tareas por vez.`);
  if (titles.some((t) => t.length > MAX_TITLE)) {
    return fail(`Cada tarea puede tener hasta ${MAX_TITLE} letras.`);
  }
  const db = await getDb();
  const [project] = await db
    .select({ id: projects.id })
    .from(projects)
    .where(eq(projects.id, data.data.projectId));
  if (!project) return fail("Ese proyecto ya no existe.");
  await db.insert(tasks).values(titles.map((title) => ({ title, projectId: project.id })));
  return done();
}

const taskChange = z
  .object({
    title: z.string().trim().min(1).max(MAX_TITLE),
    model: z.enum(TIERS as ["eco", "mid", "pro"]).nullable(),
    dueOn: z.string().refine(isDay).nullable(),
  })
  .partial()
  .refine((change) => Object.keys(change).length > 0);

export async function updateTask(taskId: string, change: z.input<typeof taskChange>): Promise<Result> {
  await requireUser();
  const key = id.safeParse(taskId);
  const data = taskChange.safeParse(change);
  if (!key.success || !data.success) return INVALID;
  const db = await getDb();
  await db
    .update(tasks)
    .set(data.data)
    .where(and(eq(tasks.id, key.data), isNull(tasks.deletedAt)));
  return done();
}

export async function setTaskRemoved(taskId: string, removed: boolean): Promise<Result> {
  await requireUser();
  const key = id.safeParse(taskId);
  if (!key.success) return INVALID;
  return attempt(() =>
    exclusive(async (tx) => {
      if (removed === true && (await hasCurrentRun(tx, eq(runs.taskId, key.data)))) {
        throw new RunError("Un agente tiene esa tarea. Primero decidí qué hacer con su trabajo.");
      }
      await tx
        .update(tasks)
        .set({ deletedAt: removed === true ? new Date() : null })
        .where(eq(tasks.id, key.data));
    }),
  );
}

// Proyectos

const projectInput = z.object({
  id: id.nullable(),
  name: z.string().trim().min(1).max(80),
  color: z.enum(COLORS.map((c) => c.hex) as [string, ...string[]]),
  /** Vacío al editar: el presupuesto no se tocó y no hay que redondearlo de nuevo. */
  budget: z.string().max(40).nullable(),
});

const MAX_MICROS = 1_000_000 * MICROS;

/** Lee un monto escrito en la moneda principal. */
async function readMoney(text: string): Promise<{ micros: number } | { error: string }> {
  const amount = parseAmount(text);
  if (amount === null) return { error: "Escribí el monto como un número mayor que cero." };
  const { base, rates } = await getSettings();
  const micros = toMicros(amount, base, rates);
  if (micros === null) return { error: "Falta la cotización de tu moneda. Cargala en Ajustes." };
  if (Math.round(micros / CENT) < 1) return { error: "Tiene que ser al menos un centavo de dólar." };
  if (micros > MAX_MICROS) return { error: "Ese monto es demasiado grande." };
  return { micros };
}

export async function saveProject(input: z.input<typeof projectInput>): Promise<Result> {
  await requireUser();
  const data = projectInput.safeParse(input);
  if (!data.success) return fail("Poné un nombre de hasta 80 letras.");
  const { id: projectId, name, color, budget } = data.data;

  let budgetMicros: number | undefined;
  if (budget !== null || !projectId) {
    const read = await readMoney(budget ?? "");
    if ("error" in read) return fail(read.error);
    budgetMicros = read.micros;
  }

  const db = await getDb();
  try {
    if (projectId) {
      await db.update(projects).set({ name, color, budgetMicros }).where(eq(projects.id, projectId));
    } else {
      await db.insert(projects).values({ name, color, budgetMicros: budgetMicros! });
    }
  } catch (error) {
    if (isDuplicate(error)) return fail("Ya hay un proyecto con ese nombre.");
    throw error;
  }
  return done();
}

function isDuplicate(error: unknown): boolean {
  const e = error as { code?: string; cause?: { code?: string } } | null;
  return e?.code === "23505" || e?.cause?.code === "23505";
}

export async function deleteProject(projectId: string): Promise<Result> {
  await requireUser();
  const key = id.safeParse(projectId);
  if (!key.success) return INVALID;
  return attempt(() =>
    exclusive(async (tx) => {
      if (await hasCurrentRun(tx, eq(runs.projectId, key.data))) {
        throw new RunError("Ese proyecto tiene un trabajo sin cerrar. Resolvelo en Mi día y después borralo.");
      }
      await tx.delete(projects).where(eq(projects.id, key.data));
    }),
  );
}

// Trabajo de los agentes

const start = z.object({
  taskId: id,
  /** Vacío: el máximo estimado, sin redondearlo por el cambio de moneda. */
  cap: z.string().max(40).nullable(),
  instructions: z.string().trim().max(10_000),
});

export async function startAgent(input: z.input<typeof start>): Promise<Result> {
  await requireUser();
  const data = start.safeParse(input);
  if (!data.success) return INVALID;
  const { taskId, cap, instructions } = data.data;
  const [task] = await (await getDb()).select().from(tasks).where(eq(tasks.id, taskId));
  if (!task) return fail("Esa tarea ya no existe.");
  const model = task.model ?? suggest(task.title).tier;
  const read = cap === null ? { micros: estimate(task.title, model).micros[1] } : await readMoney(cap);
  if ("error" in read) return fail(read.error);
  const capCents = cap === null ? Math.ceil(read.micros / CENT) : Math.round(read.micros / CENT);
  return attempt(() => startRun({ taskId, model, capCents, instructions }));
}

export async function pauseAgent(runId: string): Promise<Result> {
  await requireUser();
  const key = id.safeParse(runId);
  return key.success ? attempt(() => pauseRun(key.data)) : INVALID;
}

export async function continueAgent(runId: string): Promise<Result> {
  await requireUser();
  const key = id.safeParse(runId);
  return key.success ? attempt(() => continueRun(key.data)) : INVALID;
}

export async function raiseCap(runId: string, extra: string): Promise<Result> {
  await requireUser();
  const key = id.safeParse(runId);
  if (!key.success) return INVALID;
  const read = await readMoney(String(extra));
  if ("error" in read) return fail(read.error);
  return attempt(() => raiseRun(key.data, Math.round(read.micros / CENT)));
}

export async function finishAgent(runId: string): Promise<Result> {
  await requireUser();
  const key = id.safeParse(runId);
  return key.success ? attempt(() => finishRun(key.data)) : INVALID;
}

export async function decideResult(runId: string, approve: boolean): Promise<Result> {
  await requireUser();
  const key = id.safeParse(runId);
  return key.success ? attempt(() => decideRun(key.data, approve === true)) : INVALID;
}

export async function setMonthlyCap(text: string): Promise<Result> {
  await requireUser();
  let monthlyCapMicros: number | null = null;
  if (String(text).trim()) {
    const read = await readMoney(String(text));
    if ("error" in read) return fail(read.error);
    monthlyCapMicros = read.micros;
  }
  await (await getDb())
    .insert(settings)
    .values({ id: 1, monthlyCapMicros })
    .onConflictDoUpdate({ target: settings.id, set: { monthlyCapMicros } });
  return done();
}

// Moneda

export async function setCurrencies(input: { base: Currency; second: Currency | null }): Promise<Result> {
  await requireUser();
  const data = z.object({ base: currency, second: currency.nullable() }).safeParse(input);
  if (!data.success) return INVALID;
  const { base } = data.data;
  const second = data.data.second === base ? null : data.data.second;

  const missing = async () => {
    const { rates } = await getSettings();
    return [base, second].some((c) => c && c !== "USD" && !rates[c]);
  };
  if ((await missing()) && (!(await refreshRates()) || (await missing()))) {
    return fail("No pude traer la cotización automática. Cargala a mano acá abajo y volvé a elegir la moneda.");
  }

  const change = { baseCurrency: base, secondCurrency: second };
  await (await getDb())
    .insert(settings)
    .values({ id: 1, ...change })
    .onConflictDoUpdate({ target: settings.id, set: change });
  return done();
}

export async function setManualRate(code: Currency, text: string): Promise<Result> {
  await requireUser();
  const data = currency.exclude(["USD"]).safeParse(code);
  const value = parseAmount(String(text));
  if (!data.success) return INVALID;
  if (value === null || value > 1e9 || value < 1e-6) return fail("Escribí la cotización como un número mayor que cero.");
  await saveManualRate(data.data, value);
  return done();
}

export async function setAutoRate(code: Currency): Promise<Result> {
  await requireUser();
  const data = currency.exclude(["USD"]).safeParse(code);
  if (!data.success) return INVALID;
  const current = (await getSettings()).info.find((r) => r.currency === data.data);
  if (!current?.auto && !(await refreshRates())) {
    return fail("No pude traer la cotización automática. Sigue la que cargaste a mano.");
  }
  await setAutomaticRate(data.data);
  return done();
}

// Clave de Anthropic

export async function saveKey(value: string): Promise<Result> {
  await requireUser();
  const key = z.string().trim().max(500).regex(/^sk-ant-[\w-]{20,}$/).safeParse(value);
  if (!key.success) return fail("Eso no parece una clave de API de Anthropic. Empiezan con sk-ant-.");
  let ciphertext: string;
  try {
    ciphertext = encrypt(key.data, "anthropic");
  } catch (error) {
    if (error instanceof MissingKeyError) {
      return fail("Falta la llave de cifrado. Ejecutá npm run setup y volvé a iniciar la aplicación.");
    }
    throw error;
  }
  const row = { ciphertext, last4: key.data.slice(-4), updatedAt: new Date() };
  await exclusive(async (tx) => {
    await tx
      .insert(secrets)
      .values({ provider: "anthropic", ...row })
      .onConflictDoUpdate({ target: secrets.provider, set: row });
    // La clave nueva puede ser de otra cuenta, donde no existe lo que ya se había creado.
    await tx.delete(providerSetup);
  });
  return done();
}

export async function deleteKey(): Promise<Result> {
  await requireUser();
  return attempt(() =>
    exclusive(async (tx) => {
      const [open] = await tx.select({ id: runs.id }).from(runs).where(inArray(runs.status, OPEN)).limit(1);
      if (open) throw new RunError("Hay un trabajo abierto que necesita la clave. Terminalo en Mi día y después borrala.");
      await tx.delete(secrets).where(eq(secrets.provider, "anthropic"));
      await tx.delete(providerSetup);
    }),
  );
}
