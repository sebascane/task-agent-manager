import "server-only";
import { eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { rates, settings } from "@/db/schema";
import { CURRENCY_CODES, type Currency, type RateMap } from "./money";

const SOURCE = "https://open.er-api.com/v6/latest/USD";
const FRESH_MS = 24 * 3_600_000;
const RETRY_MS = 10 * 60_000;

export type RateInfo = {
  currency: Currency;
  mode: "auto" | "manual";
  auto: number | null;
  autoAt: Date | null;
  manual: number | null;
};

export type Settings = {
  base: Currency;
  second: Currency | null;
  rates: RateMap;
  info: RateInfo[];
  /** Máximo por mes entre todos los proyectos, si hay. */
  monthlyCapMicros: number | null;
  /** Conviene pedir cotizaciones nuevas. */
  stale: boolean;
};

const isCurrency = (value: string | null): value is Currency =>
  CURRENCY_CODES.includes(value as Currency);

export async function getSettings(): Promise<Settings> {
  const db = await getDb();
  const [[row], rows] = await Promise.all([
    db.select().from(settings),
    db.select().from(rates),
  ]);
  const base = isCurrency(row?.baseCurrency ?? null) ? (row.baseCurrency as Currency) : "USD";
  const second = isCurrency(row?.secondCurrency ?? null) ? (row.secondCurrency as Currency) : null;

  const info = CURRENCY_CODES.filter((c) => c !== "USD").map((currency): RateInfo => {
    const r = rows.find((x) => x.currency === currency);
    return {
      currency,
      mode: r?.mode ?? "auto",
      auto: r?.autoRate ?? null,
      autoAt: r?.autoAt ?? null,
      manual: r?.manualRate ?? null,
    };
  });
  const map: RateMap = {};
  for (const r of info) {
    const value = r.mode === "manual" ? r.manual : r.auto;
    if (value) map[r.currency] = value;
  }

  const used = info.filter((r) => r.mode === "auto" && (r.currency === base || r.currency === second));
  const old = used.some((r) => !r.autoAt || Date.now() - r.autoAt.getTime() > FRESH_MS);
  const tried = row?.ratesTriedAt?.getTime() ?? 0;
  const monthlyCapMicros = row?.monthlyCapMicros ?? null;
  return { base, second, rates: map, info, monthlyCapMicros, stale: old && Date.now() - tried > RETRY_MS };
}

/** Trae las cotizaciones del día. Si falla, quedan las últimas guardadas. */
export async function refreshRates(): Promise<boolean> {
  const db = await getDb();
  const now = new Date();
  await db
    .insert(settings)
    .values({ id: 1, ratesTriedAt: now })
    .onConflictDoUpdate({ target: settings.id, set: { ratesTriedAt: now } });
  try {
    const response = await fetch(process.env.EXCHANGE_RATE_URL || SOURCE, {
      cache: "no-store",
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) throw new Error(`respondió ${response.status}`);
    const values = readRates(await response.json());
    if (!values) throw new Error("respondió algo que no se entiende");
    await db
      .insert(rates)
      .values(values.rates.map(([currency, autoRate]) => ({ currency, autoRate, autoAt: values.at })))
      .onConflictDoUpdate({
        target: rates.currency,
        set: { autoRate: sql`excluded.auto_rate`, autoAt: sql`excluded.auto_at` },
      });
    return true;
  } catch (error) {
    console.error("No se pudo actualizar el tipo de cambio:", error instanceof Error ? error.message : error);
    return false;
  }
}

export function readRates(body: unknown): { at: Date; rates: [Currency, number][] } | null {
  const data = body as { result?: string; time_last_update_unix?: number; rates?: Record<string, unknown> } | null;
  if (data?.result !== "success" || !data.rates || !data.time_last_update_unix) return null;
  const list = CURRENCY_CODES.filter((c) => c !== "USD").flatMap((c): [Currency, number][] => {
    const value = data.rates![c];
    return typeof value === "number" && value > 0 && Number.isFinite(value) ? [[c, value]] : [];
  });
  return list.length ? { at: new Date(data.time_last_update_unix * 1000), rates: list } : null;
}

export async function saveManualRate(currency: Currency, value: number): Promise<void> {
  const db = await getDb();
  await db
    .insert(rates)
    .values({ currency, mode: "manual", manualRate: value })
    .onConflictDoUpdate({ target: rates.currency, set: { mode: "manual", manualRate: value } });
}

export async function setAutomaticRate(currency: Currency): Promise<void> {
  const db = await getDb();
  await db.update(rates).set({ mode: "auto" }).where(eq(rates.currency, currency));
}
