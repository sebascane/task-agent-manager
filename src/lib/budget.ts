import "server-only";
import { inArray, or, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { OPEN, runs, type RunStatus } from "@/db/schema";
import { MICROS } from "./money";

/** El proveedor cuenta en centavos de dólar; la aplicación, en millonésimas. */
export const CENT = MICROS / 100;

export type Usage = { spent: number; reserved: number };
const none = (): Usage => ({ spent: 0, reserved: 0 });

/** Gastado este mes y apartado para los trabajos abiertos, en millonésimas de dólar. */
export async function monthUsage(db: Pick<Db, "select">) {
  const zone = process.env.APP_TIMEZONE || "America/Asuncion";
  const month = (at: unknown) => sql`date_trunc('month', ${at} at time zone ${zone})`;
  const rows = await db
    .select({
      projectId: runs.projectId, status: runs.status, capCents: runs.capCents, costCents: runs.costCents,
    })
    .from(runs)
    .where(or(inArray(runs.status, OPEN), sql`${month(runs.startedAt)} = ${month(sql`now()`)}`));

  const total = none();
  const byProject: Record<string, Usage> = {};
  for (const r of rows) {
    const left = (OPEN as RunStatus[]).includes(r.status) ? Math.max(0, r.capCents - r.costCents) : 0;
    for (const u of [total, r.projectId && (byProject[r.projectId] ??= none())]) {
      if (!u) continue;
      u.spent += r.costCents * CENT;
      u.reserved += left * CENT;
    }
  }
  return { total, of: (projectId: string) => byProject[projectId] ?? none() };
}
