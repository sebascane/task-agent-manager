import { randomBytes } from "node:crypto";
import { beforeEach, expect, test } from "vitest";
import { decrypt, encrypt, MissingKeyError } from "@/lib/crypto";

const secret = "sk-ant-ejemplo-de-prueba-0000";
beforeEach(() => {
  process.env.APP_ENCRYPTION_KEY = randomBytes(32).toString("base64");
});

test("descifra lo que cifró y no deja el texto a la vista", () => {
  const sealed = encrypt(secret, "anthropic");
  expect(sealed).not.toContain(secret);
  expect(Buffer.from(sealed.split(".")[3], "base64url").toString()).not.toContain("sk-ant");
  expect(decrypt(sealed, "anthropic")).toBe(secret);
});

test("cifrar dos veces da resultados distintos", () => {
  expect(encrypt(secret, "anthropic")).not.toBe(encrypt(secret, "anthropic"));
});

test("rechaza otro proveedor, otra llave o un texto alterado", () => {
  const sealed = encrypt(secret, "anthropic");
  expect(() => decrypt(sealed, "otro")).toThrow();
  const parts = sealed.split(".");
  const body = Buffer.from(parts[3], "base64url");
  body[0] ^= 1;
  expect(() => decrypt([...parts.slice(0, 3), body.toString("base64url")].join("."), "anthropic")).toThrow();
  process.env.APP_ENCRYPTION_KEY = randomBytes(32).toString("base64");
  expect(() => decrypt(sealed, "anthropic")).toThrow();
});

test("no cifra sin una llave de 32 bytes", () => {
  process.env.APP_ENCRYPTION_KEY = "corta";
  expect(() => encrypt(secret, "anthropic")).toThrow(MissingKeyError);
});
