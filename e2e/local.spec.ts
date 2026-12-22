import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";

const KEY = "sk-ant-api03-clave-falsa-para-pruebas-Zx9Q";

function filesIn(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => path.join(f.parentPath, f.name));
}

test("recorrido completo de la primera etapa", async ({ page }) => {
  test.setTimeout(120_000);
  const received: string[] = [];
  page.on("response", async (r) => received.push(await r.text().catch(() => "")));
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));

  await page.goto("/");
  await page.getByRole("button", { name: "Entrar en modo local" }).click();

  // Moneda principal en guaraníes, con cotización automática.
  await page.getByRole("link", { name: "Ajustes" }).click();
  const base = page.getByRole("group", { name: "Moneda principal" });
  await base.getByRole("button", { name: "Guaraní" }).click();
  await expect(base.getByRole("button", { name: "Guaraní" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("group", { name: "Mostrar también en" }).getByRole("button", { name: "Dólar" }).click();
  await expect(page.getByLabel("1 dólar en guaraní")).toHaveValue("6.239");

  // Proyecto con presupuesto en guaraníes.
  await page.getByRole("link", { name: "Mi día" }).click();
  await page.getByRole("link", { name: "Crear mi primer proyecto" }).click();
  await page.getByLabel("Nombre del proyecto").fill("Tienda Aurora");
  await page.getByLabel(/Presupuesto por mes/).fill("100.000");
  await page.getByRole("button", { name: "Crear proyecto" }).click();
  await expect(page.getByText("₲ 100.000 por mes")).toBeVisible();
  await expect(page.getByText("≈ US$ 16,03")).toBeVisible();

  // No se repite el nombre.
  await page.getByRole("button", { name: "Nuevo proyecto" }).click();
  await page.getByLabel("Nombre del proyecto").fill("tienda aurora");
  await page.getByLabel(/Presupuesto por mes/).fill("5000");
  await page.getByRole("button", { name: "Crear proyecto" }).click();
  await expect(page.getByText("Ya hay un proyecto con ese nombre.")).toBeVisible();
  await page.getByRole("button", { name: "Cancelar" }).click();

  // Tres tareas de una vez.
  await page.getByRole("link", { name: "Agregar tareas" }).click();
  await page.getByLabel("Tareas nuevas, una por línea").fill(
    "- Corregir el botón de compra\n- Agregar la galería de obras\n- Integrar la pasarela de pagos",
  );
  await page.getByRole("button", { name: "Agregar 3" }).click();
  await expect(page.getByRole("article")).toHaveCount(3);
  const first = page.getByRole("article").filter({ hasText: "Corregir" });
  await expect(first).toContainText("Haiku 5.5 · sugerido");

  // Cambiar el modelo cambia el total.
  const total = page.getByTestId("total");
  const before = await total.textContent();
  await first.getByRole("button", { name: /Corregir/ }).click();
  await first.getByRole("button", { name: /^Opus/ }).click();
  await expect(first).toContainText("Opus 5.6 · elegido por vos");
  await expect(total).not.toHaveText(before!);

  // La que vence pasa primero.
  const last = page.getByRole("article").filter({ hasText: "Integrar" });
  await last.getByRole("button", { name: /Integrar/ }).click();
  await last.getByRole("button", { name: "Mañana" }).click();
  await expect(page.getByRole("article").first()).toContainText("Vence mañana");

  // Quitar y deshacer.
  await first.getByRole("button", { name: "Quitar tarea" }).click();
  await expect(page.getByRole("article")).toHaveCount(2);
  await page.getByRole("button", { name: "Deshacer" }).click();
  await expect(page.getByRole("article")).toHaveCount(3);

  // Cotización a mano.
  await page.getByRole("link", { name: "Ajustes" }).click();
  await page.getByRole("button", { name: "Manual" }).click();
  await page.getByLabel("1 dólar en guaraní").fill("7.000");
  await page.getByRole("button", { name: "Guardar cotización" }).click();
  await expect(page.getByText("Cotización guardada")).toBeVisible();

  // Una moneda que el servicio no trae se carga a mano. La respuesta falsa no incluye el euro.
  await base.getByRole("button", { name: "Euro" }).click();
  await expect(page.getByText("No pude traer la cotización automática")).toBeVisible();
  await page.getByLabel("1 dólar en euro").fill("0,93");
  await page.getByRole("button", { name: "Guardar cotización" }).last().click();
  await base.getByRole("button", { name: "Euro" }).click();
  await expect(base.getByRole("button", { name: "Euro" })).toHaveAttribute("aria-pressed", "true");

  // La clave se guarda y no vuelve a salir del servidor.
  received.length = 0;
  await page.getByLabel("Clave de API").fill(KEY);
  await page.getByRole("button", { name: "Guardar clave" }).click();
  await expect(page.getByText("Guardada, termina en Zx9Q")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Guardada, termina en Zx9Q")).toBeVisible();
  expect(await page.content()).not.toContain(KEY);
  expect(received.join("\n")).not.toContain(KEY);

  // Tampoco queda escrita en la base ni en los registros.
  const data = process.env.E2E_DATA!;
  const files = [
    path.join(data, "terminal.log"),
    ...filesIn(path.join(data, "local")),
    ...filesIn(".next/dev/logs"),
  ];
  expect(files.length).toBeGreaterThan(10);
  for (const file of files) {
    expect(readFileSync(file).includes("clave-falsa-para-pruebas"), file).toBe(false);
  }

  await page.getByRole("button", { name: "Borrar clave" }).click();
  await page.getByRole("button", { name: "Sí, borrar" }).click();
  await expect(page.getByLabel("Clave de API")).toBeVisible();
  expect(errors).toEqual([]);
});

test("el modo local no se abre desde otra dirección", async ({ request }) => {
  const response = await request.get("/ingresar", { headers: { Host: "ejemplo.com" } });
  expect(await response.text()).not.toContain("Entrar en modo local");
});
