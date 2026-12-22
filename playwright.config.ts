import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

// Los procesos de Playwright vuelven a leer este archivo: la carpeta se crea una sola vez.
const data = (process.env.E2E_DATA ??= mkdtempSync(path.join(tmpdir(), "tam-e2e-")));
const common = {
  APP_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
  APP_TIMEZONE: "America/Asuncion",
  DATABASE_URL: "",
  EXCHANGE_RATE_URL: "http://127.0.0.1:3199/",
};
const LOCAL = "http://localhost:3100";
const PUBLISHED = "http://localhost:3101";

export default defineConfig({
  testDir: "e2e",
  workers: 1,
  reporter: "list",
  use: { trace: "retain-on-failure", locale: "es-PY" },
  projects: [
    { name: "local", testMatch: "local.spec.ts", use: { ...devices["Desktop Chrome"], baseURL: LOCAL } },
    { name: "publicada", testMatch: "github.spec.ts", use: { ...devices["Desktop Chrome"], baseURL: PUBLISHED } },
  ],
  webServer: [
    { command: "node e2e/cotizaciones-falsas.mjs", url: "http://127.0.0.1:3199/" },
    {
      // La salida se guarda para comprobar que la clave no aparezca en ella.
      command: `npx next dev -H 127.0.0.1 -p 3100 > "${path.join(data, "terminal.log")}" 2>&1`,
      url: `${LOCAL}/ingresar`,
      env: {
        ...common, APP_URL: LOCAL, DATA_DIR: path.join(data, "local"),
        GITHUB_CLIENT_ID: "", GITHUB_CLIENT_SECRET: "", ALLOWED_GITHUB_LOGIN: "",
      },
    },
    {
      // Usa la versión compilada: antes hace falta "npm run build".
      command: "npx next start -H 127.0.0.1 -p 3101",
      url: `${PUBLISHED}/ingresar`,
      env: {
        ...common, APP_URL: PUBLISHED, DATA_DIR: path.join(data, "publicada"),
        GITHUB_CLIENT_ID: "cliente", GITHUB_CLIENT_SECRET: "secreto", ALLOWED_GITHUB_LOGIN: "Duena",
        NODE_OPTIONS: "--import ./e2e/github-falso.mjs",
      },
    },
  ],
});
