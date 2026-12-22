import { expect, test } from "vitest";
import { equivalent, formatMicros, main, parseAmount, toMicros } from "@/lib/money";

const rates = { PYG: 6239, EUR: 0.93 };

test.each([
  ["100.000", 100000],
  ["100000", 100000],
  ["16,50", 16.5],
  ["16.5", 16.5],
  ["1.234,56", 1234.56],
  ["1.234.567", 1234567],
])("lee %s", (text, value) => expect(parseAmount(text)).toBe(value));

test.each(["", "0", "-5", "abc", "1,2,3", "1.23.4", "10 USD", "1e9"])("rechaza %j", (text) =>
  expect(parseAmount(text)).toBeNull());

test("un presupuesto en guaraníes vuelve igual después de guardarse en dólares", () => {
  for (const amount of [1, 999, 100_000, 5_000_000]) {
    const micros = toMicros(amount, "PYG", rates)!;
    expect(formatMicros(micros, "PYG", rates)!.replace(/\D/g, "")).toBe(String(amount));
  }
});

test("muestra moneda principal y equivalente", () => {
  const view = { base: "PYG", second: "USD", rates } as const;
  expect(main(16_028_209, view)).toBe("₲\u00a0100.000");
  expect(equivalent(16_028_209, view)).toBe("≈ US$\u00a016,03");
});

test("sin cotización no inventa un monto", () => {
  expect(toMicros(100, "ARS", rates)).toBeNull();
  expect(main(1_000_000, { base: "ARS", second: null, rates })).toBe("US$\u00a01,00");
});
