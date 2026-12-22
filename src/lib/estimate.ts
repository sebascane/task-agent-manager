import { MICROS } from "./money";

export const MODELS = {
  eco: {
    id: "claude-haiku-5-5",
    name: "Haiku 5.5",
    text: "El más rápido y barato. Para textos, resúmenes y cambios chicos.",
    input: 0.1,
    output: 0.5,
  },
  mid: {
    id: "claude-sonnet-5-6",
    name: "Sonnet 5.6",
    text: "Equilibrado. Para la mayoría de las tareas.",
    input: 2,
    output: 10,
  },
  pro: {
    id: "claude-opus-5-6",
    name: "Opus 5.6",
    text: "El más potente. Para lo difícil o muy grande.",
    input: 4,
    output: 20,
  },
} as const;

export type Tier = keyof typeof MODELS;
export const TIERS = Object.keys(MODELS) as Tier[];

type Size = "S" | "M" | "L";

/**
 * Supuestos propios, todavía sin historial: tokens totales y minutos de trabajo,
 * de mínimo a máximo. Se van a corregir con el gasto real de las tareas.
 */
const SIZES: Record<Size, { tokens: [number, number]; minutes: [number, number] }> = {
  S: { tokens: [50_000, 110_000], minutes: [10, 25] },
  M: { tokens: [180_000, 360_000], minutes: [30, 75] },
  L: { tokens: [450_000, 900_000], minutes: [60, 150] },
};
const INPUT_SHARE = 0.8;
/** Precio de Anthropic por hora de trabajo de un agente en la nube. */
const USD_PER_HOUR = 0.08;

const has = (text: string, stems: string[]) =>
  new RegExp(`(?<!\\p{L})(?:${stems.join("|")})`, "iu").test(text);

/** Deduce tipo y tamaño a partir de las palabras del título. */
export function classify(title: string): { text: boolean; size: Size } {
  const text = has(title, [
    "text", "escrib", "redact", "correo", "publicaci", "bolet", "descripci",
    "traduc", "analiz", "análisis", "compar", "investig", "resum", "busc",
  ]);
  const size = has(title, ["integr", "migra", "sistema", "rediseñ", "pasarela", "pago", "complet"])
    ? "L"
    : has(title, [
          "correg", "corrig", "cambi", "título", "color", "ajust", "resum", "botón",
          "actualiz", "traduc", "correo",
        ])
      ? "S"
      : "M";
  return { text, size };
}

const REASONS: Record<Tier, string> = {
  eco: "Parece corta o de texto: alcanza con el más barato.",
  mid: "Parece una tarea mediana: conviene el equilibrado.",
  pro: "Parece grande y delicada: conviene el más potente.",
};

export function suggest(title: string): { tier: Tier; reason: string } {
  const { text, size } = classify(title);
  const tier: Tier = size === "S" || (text && size === "M") ? "eco" : size === "L" && !text ? "pro" : "mid";
  return { tier, reason: REASONS[tier] };
}

export type Estimate = { tokens: [number, number]; micros: [number, number] };

export function estimate(title: string, tier: Tier): Estimate {
  const { tokens, minutes } = SIZES[classify(title).size];
  const model = MODELS[tier];
  const perMillion = INPUT_SHARE * model.input + (1 - INPUT_SHARE) * model.output;
  const cost = (i: 0 | 1) =>
    Math.round(((tokens[i] / 1e6) * perMillion + (minutes[i] / 60) * USD_PER_HOUR) * MICROS);
  return { tokens, micros: [cost(0), cost(1)] };
}

export function sum(list: Estimate[]): Estimate {
  return list.reduce<Estimate>(
    (a, b) => ({
      tokens: [a.tokens[0] + b.tokens[0], a.tokens[1] + b.tokens[1]],
      micros: [a.micros[0] + b.micros[0], a.micros[1] + b.micros[1]],
    }),
    { tokens: [0, 0], micros: [0, 0] },
  );
}

export function formatTokens(n: number): string {
  return n >= 1e6
    ? `${(n / 1e6).toFixed(1).replace(".", ",")} M`
    : `${Math.round(n / 1000)} mil`;
}
