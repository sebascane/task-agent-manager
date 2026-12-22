// Crea .env.local con una llave de cifrado propia. No pisa uno que ya exista.
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const target = new URL("../.env.local", import.meta.url);
if (existsSync(target)) {
  console.log("Ya existe .env.local, no cambié nada.");
} else {
  const example = readFileSync(new URL("../.env.example", import.meta.url), "utf8");
  const key = randomBytes(32).toString("base64");
  writeFileSync(target, example.replace(/^APP_ENCRYPTION_KEY=.*$/m, `APP_ENCRYPTION_KEY=${key}`), { mode: 0o600 });
  console.log("Listo: creé .env.local con tu llave de cifrado. Ahora ejecutá: npm run dev");
}
