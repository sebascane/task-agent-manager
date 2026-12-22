import { WORKING, type RunStatus } from "@/db/schema";
import type { Snapshot } from "./provider";

export type RunState = {
  status: RunStatus;
  capCents: number;
  costCents: number;
  tokens: number;
  idleEventId: string | null;
  warnedAt: Date | null;
  sentAt: Date;
};

export type RunChange = Partial<
  RunState & { result: string | null; error: string; endedAt: Date }
>;
export type Notice = "warn" | "capped" | "review" | "error";

export const WARN_AT = 0.8;
/** Si en este tiempo no hay señales de un pedido, se da por perdido. */
export const LOST_MS = 3 * 60_000;

/** Qué cambia en un trabajo según lo que informa el proveedor. */
export function advance(run: RunState, seen: Snapshot, now: Date): { change: RunChange; notice?: Notice } {
  if (!(WORKING as RunStatus[]).includes(run.status)) return { change: {} };
  const change: RunChange = {};
  // El proveedor puede informar con atraso: el gasto nunca baja.
  const costCents = Math.max(run.costCents, seen.costCents);
  if (costCents !== run.costCents) change.costCents = costCents;
  if (seen.tokens > run.tokens) change.tokens = seen.tokens;

  let notice: Notice | undefined;
  if (!run.warnedAt && costCents >= run.capCents * WARN_AT) {
    change.warnedAt = now;
    notice = "warn";
  }
  const lost = now.getTime() - run.sentAt.getTime() > LOST_MS;

  switch (seen.state) {
    case "running":
      if (run.status === "starting") change.status = "running";
      break;
    case "unsent":
      if (run.status === "starting" && lost) {
        return fail(change, "El pedido no llegó a Anthropic. No se gastó nada.", now);
      }
      break;
    case "failed":
      if (seen.message) change.result = seen.message;
      return fail(change, seen.error, now);
    case "stopped": {
      // Es la detención anterior: todavía no tomó el último pedido.
      if (seen.stopId === run.idleEventId && !lost) break;
      change.idleEventId = seen.stopId;
      change.result = seen.message;
      if (seen.reason === "cap") {
        change.status = "capped";
        notice = "capped";
      } else if (run.status === "pausing" || seen.stopId === run.idleEventId) {
        change.status = "paused";
      } else {
        change.status = "review";
        change.endedAt = now;
        notice = "review";
      }
    }
  }
  return { change, notice };
}

function fail(change: RunChange, error: string, now: Date): { change: RunChange; notice: Notice } {
  return { change: { ...change, status: "error", error, endedAt: now }, notice: "error" };
}
