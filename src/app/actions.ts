"use server";

import { and, eq, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db";
import { projects, secrets, settings, tasks } from "@/db/schema";
import { createSession, destroySession, localAccessAllowed, requireUser } from "@/lib/auth";
import { COLORS } from "@/lib/colors";
import { encrypt, MissingKeyError } from "@/lib/crypto";
import { isDay } from "@/lib/dates";
import { TIERS } from "@/lib/estimate";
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
  const db = await getDb();
  await db
    .update(tasks)
    .set({ deletedAt: removed === true ? new Date() : null })
    .where(eq(tasks.id, key.data));
  return done();
}

// Proyectos

const projectInput = z.object({
  id: id.nullable(),
  name: z.string().trim().min(1).max(80),
  color: z.enum(COLORS.map((c) => c.hex) as [string, ...string[]]),
  /** Vacío al editar: el presupuesto no se tocó y no hay que redondearlo de nuevo. */
  budget: z.string().max(40).nullable(),
});

const MAX_BUDGET_MICROS = 1_000_000 * MICROS;

export async function saveProject(input: z.input<typeof projectInput>): Promise<Result> {
  await requireUser();
  const data = projectInput.safeParse(input);
  if (!data.success) return fail("Poné un nombre de hasta 80 letras.");
  const { id: projectId, name, color, budget } = data.data;

  let budgetMicros: number | undefined;
  if (budget !== null || !projectId) {
    const amount = parseAmount(budget ?? "");
    if (amount === null) return fail("Escribí el presupuesto como un número mayor que cero.");
    const { base, rates } = await getSettings();
    const micros = toMicros(amount, base, rates);
    if (micros === null) return fail("Falta la cotización de tu moneda. Cargala en Ajustes.");
    if (micros < MICROS / 100) return fail("El presupuesto tiene que ser de al menos un centavo de dólar.");
    if (micros > MAX_BUDGET_MICROS) return fail("Ese presupuesto es demasiado grande.");
    budgetMicros = micros;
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
  await (await getDb()).delete(projects).where(eq(projects.id, key.data));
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
  await (await getDb())
    .insert(secrets)
    .values({ provider: "anthropic", ...row })
    .onConflictDoUpdate({ target: secrets.provider, set: row });
  return done();
}

export async function deleteKey(): Promise<Result> {
  await requireUser();
  await (await getDb()).delete(secrets).where(eq(secrets.provider, "anthropic"));
  return done();
}
