import "server-only";
import { and, asc, desc, eq, inArray, isNull, notExists, sql, type SQL } from "drizzle-orm";
import { getDb } from "@/db";
import { CURRENT, projects, runs, secrets, tasks, WORKING } from "@/db/schema";

export async function listProjects() {
  const db = await getDb();
  return db
    .select({
      id: projects.id,
      name: projects.name,
      color: projects.color,
      budgetMicros: projects.budgetMicros,
    })
    .from(projects)
    .orderBy(asc(projects.createdAt));
}

/** Pendientes que no tiene ningún agente. */
export async function listTasks() {
  const db = await getDb();
  const taken = db
    .select({ id: runs.id })
    .from(runs)
    .where(and(eq(runs.taskId, tasks.id), inArray(runs.status, CURRENT)));
  return db
    .select({
      id: tasks.id,
      projectId: tasks.projectId,
      title: tasks.title,
      model: tasks.model,
      dueOn: tasks.dueOn,
    })
    .from(tasks)
    .where(and(isNull(tasks.deletedAt), eq(tasks.status, "pending"), notExists(taken)))
    .orderBy(sql`${tasks.dueOn} asc nulls last`, asc(tasks.seq));
}

async function selectRuns(where: SQL, order: SQL, limit = 1000) {
  const db = await getDb();
  return db
    .select({
      id: runs.id,
      projectId: runs.projectId,
      title: tasks.title,
      model: runs.model,
      status: runs.status,
      capCents: runs.capCents,
      costCents: runs.costCents,
      tokens: runs.tokens,
      result: runs.result,
      error: runs.error,
    })
    .from(runs)
    .innerJoin(tasks, eq(tasks.id, runs.taskId))
    .where(where)
    .orderBy(order)
    .limit(limit);
}

/** Trabajos sin cerrar: en marcha, detenidos o esperando revisión. */
export const listRuns = () => selectRuns(inArray(runs.status, CURRENT), desc(runs.startedAt));

export const listApproved = () => selectRuns(eq(runs.status, "approved"), desc(runs.decidedAt), 10);

export async function isWorking() {
  const db = await getDb();
  return (await db.select({ id: runs.id }).from(runs).where(inArray(runs.status, WORKING)).limit(1)).length > 0;
}

/** Lo único de una clave que puede salir del servidor. */
export async function keyInfo(provider: string) {
  const db = await getDb();
  const [row] = await db
    .select({ last4: secrets.last4, updatedAt: secrets.updatedAt })
    .from(secrets)
    .where(eq(secrets.provider, provider));
  return row ?? null;
}

export type Project = Awaited<ReturnType<typeof listProjects>>[number];
export type Task = Awaited<ReturnType<typeof listTasks>>[number];
export type Run = Awaited<ReturnType<typeof listRuns>>[number];
