import { expect, test } from "vitest";
import { advance, LOST_MS, type RunState } from "@/lib/agents/advance";
import type { Snapshot } from "@/lib/agents/provider";

const now = new Date("2026-12-22T15:00:00Z");
const run = (more: Partial<RunState> = {}): RunState => ({
  status: "running", capCents: 100, costCents: 10, tokens: 1000, idleEventId: null, warnedAt: null, sentAt: now, ...more,
});
const seen = (more: object): Snapshot =>
  ({ state: "running", costCents: 10, tokens: 1000, message: null, ...more }) as Snapshot;
const later = new Date(now.getTime() + LOST_MS + 1);

test("avisa una sola vez al 80 % y sigue trabajando", () => {
  expect(advance(run(), seen({ costCents: 79 }), now).notice).toBeUndefined();
  const first = advance(run(), seen({ costCents: 80 }), now);
  expect(first).toEqual({ change: { costCents: 80, warnedAt: now }, notice: "warn" });
  expect(advance(run({ warnedAt: now }), seen({ costCents: 90 }), now).notice).toBeUndefined();
});

test("al llegar al tope se detiene y conserva lo hecho", () => {
  const { change, notice } = advance(
    run(), seen({ state: "stopped", reason: "cap", stopId: "a", costCents: 101, message: "Voy por la mitad" }), now,
  );
  expect(change).toMatchObject({ status: "capped", costCents: 101, idleEventId: "a", result: "Voy por la mitad" });
  expect(change.endedAt).toBeUndefined();
  expect(notice).toBe("capped");
});

test("terminar pasa a revisión, y terminar mientras se pausa queda en pausa", () => {
  const end = seen({ state: "stopped", reason: "finished", stopId: "a", message: "Listo" });
  expect(advance(run(), end, now).change).toMatchObject({ status: "review", endedAt: now, result: "Listo" });
  expect(advance(run({ status: "pausing" }), end, now).change.status).toBe("paused");
});

test("después de seguir, no confunde la detención anterior con una nueva", () => {
  const old = seen({ state: "stopped", reason: "finished", stopId: "a" });
  expect(advance(run({ idleEventId: "a" }), old, now).change).toEqual({});
  // Si el pedido de seguir se perdió, vuelve a quedar en pausa en vez de "trabajando" para siempre.
  expect(advance(run({ idleEventId: "a" }), old, later).change.status).toBe("paused");
});

test("un pedido que nunca llegó termina en error", () => {
  const unsent = seen({ state: "unsent", costCents: 0 });
  expect(advance(run({ status: "starting" }), unsent, now).change).toEqual({});
  expect(advance(run({ status: "starting" }), unsent, later).change.status).toBe("error");
});

test("el gasto nunca baja y lo cerrado no cambia", () => {
  expect(advance(run({ costCents: 50 }), seen({ costCents: 20 }), now).change).toEqual({});
  expect(advance(run({ status: "approved" }), seen({ costCents: 90 }), now).change).toEqual({});
});
