import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

const KEY = "sk-ant-api03-clave-falsa-para-agentes-Ag3n";
const TASK = "Agregar la galería del museo";

test("un agente trabaja, se detiene en su tope y espera la aprobación", async ({ page, request }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));

  await page.goto("/ingresar");
  await page.getByRole("button", { name: "Entrar en modo local" }).click();
  await page.getByRole("link", { name: "Ajustes" }).click();
  await page.getByRole("group", { name: "Moneda principal" }).getByRole("button", { name: "Dólar" }).click();
  await expect(page.getByLabel("Monto, en US$")).toBeVisible();

  await page.getByRole("link", { name: "Proyectos" }).click();
  await page.getByRole("button", { name: "Nuevo proyecto" }).click();
  await page.getByLabel("Nombre del proyecto").fill("Museo Norte");
  await page.getByLabel(/Presupuesto por mes/).fill("5");
  await page.getByRole("button", { name: "Crear proyecto" }).click();
  await page.locator("section", { hasText: "Museo Norte" }).getByRole("link", { name: "Agregar tareas" }).click();
  await page.getByLabel("Tareas nuevas, una por línea").fill(`${TASK}\nCorregir el mapa que falla`);
  await page.getByRole("button", { name: "Agregar 2" }).click();

  // Sin clave no se puede empezar.
  await page.getByRole("link", { name: "Cargar mi clave" }).click();
  await page.getByLabel("Clave de API").fill(KEY);
  await page.getByRole("button", { name: "Guardar clave" }).click();
  await expect(page.getByText("Guardada, termina en Ag3n")).toBeVisible();
  await page.getByRole("link", { name: "Mi día" }).click();

  // Un tope que no entra en el presupuesto no deja empezar.
  await page.getByLabel("¿Con cuál empezamos?").selectOption({ label: `${TASK} (Museo Norte)` });
  const cap = page.getByLabel(/Se detiene al gastar/);
  const go = page.getByRole("button", { name: "Empezar" });
  await cap.fill("5,01");
  await expect(page.getByText("te quedan US$ 5,00 para Museo Norte")).toBeVisible();
  await expect(go).toBeDisabled();

  await cap.fill("0,60");
  await page.getByLabel(/Detalles para el agente/).fill("Doce obras, tres por fila.");
  await go.click();
  const run = page.getByRole("article", { name: TASK });
  await expect(run).toContainText("Trabajando");
  await expect(go).toBeDisabled();
  await expect(page.getByText(`Ya usó el 80 % del tope: ${TASK}`)).toBeVisible({ timeout: 20_000 });
  await expect(run).toContainText("Se detuvo en su tope", { timeout: 10_000 });
  await expect(run.getByTestId("gastado")).toHaveText("US$ 0,60");

  // Con más dinero sigue sola. Se puede pausar y seguir.
  await run.getByLabel("¿Le das más para que siga?").fill("0,40");
  await run.getByRole("button", { name: "Agregar y seguir" }).click();
  await expect(run).toContainText("de US$ 1,00");
  await run.getByRole("button", { name: "Pausar" }).click();
  await expect(run).toContainText("En pausa");
  const spent = await run.getByTestId("gastado").textContent();
  await page.waitForTimeout(1500);
  await page.reload();
  await expect(run.getByTestId("gastado")).toHaveText(spent!);
  await run.getByRole("button", { name: "Seguir" }).click();

  // Al terminar espera la aprobación, con sus archivos.
  await expect(run).toContainText("Listo para revisar", { timeout: 30_000 });
  await expect(run.getByTestId("gastado")).toHaveText("US$ 0,90");
  await expect(run).toContainText("(Respuesta simulada para pruebas.)");
  const download = page.waitForEvent("download");
  await run.getByRole("link", { name: "resultado.md" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("resultado.md");
  expect(readFileSync(await file.path(), "utf8")).toContain("Archivo simulado");
  await run.getByRole("button", { name: "Aprobar" }).click();
  await expect(page.getByRole("heading", { name: "Terminadas" })).toBeVisible();

  // Un error se explica y la tarea se puede recuperar.
  await page.getByLabel("¿Con cuál empezamos?").selectOption({ label: "Corregir el mapa que falla (Museo Norte)" });
  await go.click();
  const failed = page.getByRole("article", { name: "Corregir el mapa que falla" });
  await expect(failed).toContainText("Falla simulada");
  await failed.getByRole("button", { name: "Volver a la lista" }).click();
  await expect(go).toBeEnabled();

  await page.getByRole("link", { name: "Proyectos" }).click();
  await expect(page.getByText("Gastado o apartado este mes: US$ 0,9")).toBeVisible();

  // Lo que se le pidió a Anthropic: aislado, sin internet y siempre con tope.
  const log: { method: string; path: string; body?: Record<string, unknown> }[] = await (
    await request.get("http://127.0.0.1:3198/pedidos")
  ).json();
  const posts = (path: string) => log.filter((r) => r.method === "POST" && r.path === path).map((r) => r.body!);
  expect(posts("/v1/agents")).toHaveLength(1);
  expect(posts("/v1/environments")).toMatchObject([{ config: { networking: { type: "limited" } } }]);
  expect(posts("/v1/agents")[0].tools).toMatchObject([
    { configs: [{ name: "web_fetch", enabled: false }, { name: "web_search", enabled: false }] },
  ]);
  const [session, ...others] = posts("/v1/sessions");
  expect(others).toHaveLength(1);
  expect(session).toMatchObject({
    agent: { model: { id: "claude-sonnet-5-6" } },
    budget: { type: "limit", max_list_cost: { amount: "60", currency: "USD" } },
  });
  expect(session).not.toHaveProperty("resources");
  expect(session).not.toHaveProperty("vault_ids");
  expect(errors).toEqual([]);
});

test("el seguimiento y los archivos piden haber entrado", async ({ request }) => {
  expect((await request.post("/api/seguimiento")).status()).toBe(401);
  const run = "/api/trabajos/00000000-0000-4000-8000-000000000000/archivos";
  expect((await request.get(run)).status()).toBe(401);
  expect((await request.get(`${run}/file_1`)).status()).toBe(401);
});
