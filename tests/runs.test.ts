import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, expect, test, vi } from "vitest";
import { getDb, type Db } from "@/db";
import { projects, runs, secrets, settings, tasks } from "@/db/schema";
import { ProviderError, type Snapshot } from "@/lib/agents/provider";

const fake = vi.hoisted(() => ({
  open: vi.fn(), send: vi.fn(), follow: vi.fn(), interrupt: vi.fn(), setCap: vi.fn(), files: vi.fn(), download: vi.fn(),
}));
vi.mock("@/lib/agents/anthropic", () => ({ anthropicProvider: fake }));
const { startRun, raiseRun, continueRun, pauseRun, finishRun, decideRun, syncRuns } = await import("@/lib/agents/runs");

let db: Db;
let projectId: string;
let taskIds: string[];

beforeAll(async () => {
  process.env.DATABASE_URL = "";
  process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "tam-runs-"));
  db = await getDb();
});

beforeEach(async () => {
  await db.delete(runs);
  await db.delete(projects);
  await db.delete(settings);
  await db.insert(secrets).values({ provider: "anthropic", ciphertext: "x", last4: "x" }).onConflictDoNothing();
  // Un dólar por mes.
  const [p] = await db.insert(projects).values({ name: "Tienda", color: "#000", budgetMicros: 1_000_000 }).returning();
  projectId = p.id;
  const list = await db.insert(tasks).values(["A", "B"].map((title) => ({ title, projectId }))).returning();
  taskIds = list.map((t) => t.id);
  vi.resetAllMocks();
  fake.open.mockResolvedValue("sesn_1");
});

const start = (i = 0, capCents = 60) => startRun({ taskId: taskIds[i], model: "eco", capCents, instructions: "" });
const all = () => db.select().from(runs);
const seen = (more: object) =>
  fake.follow.mockResolvedValue({ state: "running", costCents: 0, tokens: 0, message: null, ...more } as Snapshot);

test("no empieza si el tope no entra en lo que queda del mes", async () => {
  await expect(start(0, 101)).rejects.toThrow(/no entra/);
  expect(fake.open).not.toHaveBeenCalled();

  // Lo apartado por un trabajo detenido también cuenta.
  await start();
  await db.update(runs).set({ status: "paused" });
  await expect(start(1, 41)).rejects.toThrow(/no entra/);
  await start(1, 40);
});

test("respeta el máximo por mes entre todos los proyectos", async () => {
  await db.insert(settings).values({ id: 1, monthlyCapMicros: 500_000 });
  await expect(start(0, 51)).rejects.toThrow(/máximo por mes/);
  await start(0, 50);
});

test("de dos pedidos a la vez empieza uno solo", async () => {
  const results = await Promise.allSettled([start(0, 10), start(1, 10), start(0, 10)]);
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect(fake.send).toHaveBeenCalledTimes(1);
});

test("si Anthropic rechaza el pedido no queda nada apartado", async () => {
  fake.open.mockRejectedValueOnce(new ProviderError("Anthropic rechazó tu clave."));
  await expect(start()).rejects.toThrow("Anthropic rechazó tu clave.");
  expect(await all()).toHaveLength(0);
});

test("si se corta al mandar el pedido, no lo repite y el seguimiento lo aclara", async () => {
  fake.send.mockRejectedValueOnce(new Error("se cortó"));
  await start();
  expect((await all())[0].status).toBe("starting");
  await expect(start()).rejects.toThrow();
  seen({ costCents: 3 });
  expect((await syncRuns()).changed).toBe(true);
  expect((await all())[0]).toMatchObject({ status: "running", costCents: 3 });
  expect(fake.send).toHaveBeenCalledTimes(1);
});

test("tope, ampliación, revisión y aprobación", async () => {
  await start();
  seen({ state: "stopped", reason: "cap", stopId: "a", costCents: 61, message: "A medias" });
  expect((await syncRuns()).notices).toEqual(["Se detuvo al llegar a su tope: A"]);
  const [{ id }] = await all();

  await expect(raiseRun(id, 40)).rejects.toThrow(/no entra/);
  expect(fake.setCap).not.toHaveBeenCalled();
  await raiseRun(id, 39);
  expect(fake.setCap).toHaveBeenCalledWith("sesn_1", 100);

  // Todavía ve la detención vieja.
  await syncRuns();
  expect((await all())[0].status).toBe("running");
  seen({ state: "stopped", reason: "finished", stopId: "b", costCents: 80, message: "Listo" });
  await syncRuns();
  expect((await all())[0]).toMatchObject({ status: "review", costCents: 80, result: "Listo" });

  await decideRun(id, true);
  expect((await all())[0].status).toBe("approved");
  const [task] = await db.select().from(tasks).where(eq(tasks.id, taskIds[0]));
  expect(task.status).toBe("done");
  // Al cerrar se libera lo que no gastó.
  await start(1, 20);
});

test("si no se puede ampliar, el tope vuelve al anterior", async () => {
  await start();
  await db.update(runs).set({ status: "capped", costCents: 60 });
  const [{ id }] = await all();
  fake.setCap.mockRejectedValueOnce(new ProviderError("No"));
  await expect(raiseRun(id, 10)).rejects.toThrow("No");
  expect((await all())[0]).toMatchObject({ status: "capped", capCents: 60 });
});

test("pausar, seguir y terminar antes", async () => {
  await start();
  const [{ id }] = await all();
  await pauseRun(id);
  expect(fake.interrupt).toHaveBeenCalledWith("sesn_1");
  seen({ state: "stopped", reason: "finished", stopId: "a", costCents: 5 });
  await syncRuns();
  expect((await all())[0].status).toBe("paused");
  await continueRun(id);
  expect(fake.send).toHaveBeenCalledTimes(2);
  await expect(finishRun(id)).rejects.toThrow();
  await db.update(runs).set({ status: "paused" });
  await finishRun(id);
  await decideRun(id, false);
  // Descartado: la tarea queda pendiente y se puede volver a empezar.
  await start();
});

test("si la clave nueva es de otra cuenta, el trabajo termina en error", async () => {
  await start();
  fake.follow.mockRejectedValueOnce(new ProviderError("No está", true));
  await syncRuns();
  expect((await all())[0]).toMatchObject({ status: "error", error: "No está" });
});

test("un corte al consultar no cambia el trabajo", async () => {
  await start();
  fake.follow.mockRejectedValueOnce(new Error("se cortó"));
  expect(await syncRuns()).toMatchObject({ changed: false, problem: expect.stringContaining("No pude") });
  expect((await all())[0].status).toBe("running");
});
