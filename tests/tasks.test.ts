import { expect, test } from "vitest";
import { addDays, dueLabel, isDay, today } from "@/lib/dates";
import { classify, estimate, suggest, TIERS } from "@/lib/estimate";
import { splitTasks } from "@/lib/tasks";

test("separa una lista pegada en tareas", () => {
  expect(splitTasks("- Uno\r\n\n * Dos\n3) Tres\n4. Cuatro\n- [ ] Cinco\n  Seis  ")).toEqual([
    "Uno", "Dos", "Tres", "Cuatro", "Cinco", "Seis",
  ]);
  expect(splitTasks("3.5 horas de grabación\n-10 grados\n \n")).toEqual(["3.5 horas de grabación", "-10 grados"]);
});

test("sugiere el modelo según la tarea", () => {
  expect(suggest("Corregir el botón de compra").tier).toBe("eco");
  expect(suggest("Escribir el boletín de fin de año").tier).toBe("eco");
  expect(suggest("Agregar la galería de obras").tier).toBe("mid");
  expect(suggest("Integrar la pasarela de pagos").tier).toBe("pro");
});

test("busca palabras desde su comienzo", () => {
  // "apagos" contiene "pago" y "contexto" contiene "texto".
  expect(classify("Registrar apagones").size).toBe("M");
  expect(classify("Ampliar el contexto").text).toBe(false);
});

test("el estimado crece con el modelo y va de menor a mayor", () => {
  const costs = TIERS.map((t) => estimate("Agregar la galería", t).micros);
  for (const [low, high] of costs) expect(low).toBeLessThan(high);
  expect(costs[0][1]).toBeLessThan(costs[1][1]);
  expect(costs[1][1]).toBeLessThan(costs[2][1]);
});

test("el día se calcula en la zona horaria de la persona", () => {
  process.env.APP_TIMEZONE = "America/Asuncion";
  expect(today(new Date("2026-12-23T02:30:00Z"))).toBe("2026-12-22");
});

test("fechas", () => {
  expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  expect(isDay("2026-02-31")).toBe(false);
  expect(dueLabel("2026-12-23", "2026-12-22")).toBe("Vence mañana");
  expect(dueLabel("2026-12-20", "2026-12-22")).toBe("Venció el 20 de diciembre");
});
