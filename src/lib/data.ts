import "server-only";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { projects, secrets, tasks } from "@/db/schema";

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

export async function listTasks() {
  const db = await getDb();
  return db
    .select({
      id: tasks.id,
      projectId: tasks.projectId,
      title: tasks.title,
      model: tasks.model,
      dueOn: tasks.dueOn,
    })
    .from(tasks)
    .where(and(isNull(tasks.deletedAt), eq(tasks.status, "pending")))
    .orderBy(sql`${tasks.dueOn} asc nulls last`, asc(tasks.seq));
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
