export const CURRENCIES = {
  USD: { symbol: "US$", decimals: 2, name: "Dólar" },
  PYG: { symbol: "₲", decimals: 0, name: "Guaraní" },
  ARS: { symbol: "AR$", decimals: 0, name: "Peso argentino" },
  BRL: { symbol: "R$", decimals: 2, name: "Real" },
  EUR: { symbol: "€", decimals: 2, name: "Euro" },
} as const;

export type Currency = keyof typeof CURRENCIES;
export const CURRENCY_CODES = Object.keys(CURRENCIES) as Currency[];

/** Unidades de cada moneda por dólar. El dólar siempre vale 1. */
export type RateMap = Partial<Record<Currency, number>>;

/** Lo que las pantallas necesitan para mostrar montos. */
export type MoneyView = { base: Currency; second: Currency | null; rates: RateMap };

export const MICROS = 1_000_000;

export function formatNumber(n: number, decimals: number): string {
  const [whole, fraction] = Math.abs(n).toFixed(decimals).split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return (n < 0 ? "-" : "") + grouped + (fraction ? "," + fraction : "");
}

/** Lee un número escrito como en español: "100.000", "16,50", "1.234,56". También acepta "16.5". */
export function parseAmount(input: string): number | null {
  const s = input.trim().replace(/\s/g, "");
  let normal: string;
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) normal = s.replace(/\./g, "").replace(",", ".");
  else if (/^\d+([.,]\d+)?$/.test(s)) normal = s.replace(",", ".");
  else return null;
  const n = Number(normal);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function rateOf(currency: Currency, rates: RateMap): number | null {
  return currency === "USD" ? 1 : (rates[currency] ?? null);
}

/** Pasa un monto de `currency` a millonésimas de dólar. */
export function toMicros(amount: number, currency: Currency, rates: RateMap): number | null {
  const rate = rateOf(currency, rates);
  return rate ? Math.round((amount / rate) * MICROS) : null;
}

export function fromMicros(micros: number, currency: Currency, rates: RateMap): number | null {
  const rate = rateOf(currency, rates);
  return rate ? (micros / MICROS) * rate : null;
}

export function formatMicros(micros: number, currency: Currency, rates: RateMap): string | null {
  const amount = fromMicros(micros, currency, rates);
  if (amount === null) return null;
  const { symbol, decimals } = CURRENCIES[currency];
  return `${symbol}\u00a0${formatNumber(amount, decimals)}`;
}

/** Monto en la moneda principal. Si faltara su cotización, en dólares, que es como se guarda. */
export function main(micros: number, view: MoneyView): string {
  return formatMicros(micros, view.base, view.rates) ?? formatMicros(micros, "USD", {})!;
}

/** Equivalente en la segunda moneda, o vacío si no hay. */
export function equivalent(micros: number, view: MoneyView): string {
  if (!view.second || view.second === view.base) return "";
  const text = formatMicros(micros, view.second, view.rates);
  return text ? `≈ ${text}` : "";
}

/** Monto para escribir en un campo: sin símbolo y en la moneda principal. */
export function toField(micros: number, view: MoneyView): string {
  return formatNumber(fromMicros(micros, view.base, view.rates) ?? 0, CURRENCIES[view.base].decimals);
}
