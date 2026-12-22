/** Fecha de hoy (AAAA-MM-DD) en la zona horaria de la persona, no en la del servidor. */
export function today(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: process.env.APP_TIMEZONE || "America/Asuncion",
  }).format(now);
}

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Acepta solo fechas que existen: rechaza, por ejemplo, 2026-02-31. */
export function isDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(value);
}

export function longDay(day: string): string {
  const text = new Intl.DateTimeFormat("es", {
    timeZone: "UTC", weekday: "long", day: "numeric", month: "long",
  }).format(new Date(`${day}T00:00:00Z`));
  return text[0].toUpperCase() + text.slice(1);
}

export function dueLabel(due: string, now: string): string {
  if (due < now) return "Venció el " + shortDay(due);
  if (due === now) return "Vence hoy";
  if (due === addDays(now, 1)) return "Vence mañana";
  return "Vence el " + shortDay(due);
}

function shortDay(day: string): string {
  return new Intl.DateTimeFormat("es", { timeZone: "UTC", day: "numeric", month: "long" }).format(
    new Date(`${day}T00:00:00Z`),
  );
}
