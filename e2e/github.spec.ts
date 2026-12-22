import { expect, test, type Page } from "@playwright/test";

/** Hace de GitHub: acepta el pedido de ingreso y vuelve con el usuario como código. */
async function githubAnswers(page: Page, user: string, state?: string) {
  await page.route("**/api/auth/github", async (route) => {
    const response = await route.fetch({ maxRedirects: 0 });
    const target = new URL(response.headers().location);
    expect(target.origin + target.pathname).toBe("https://github.com/login/oauth/authorize");
    const sent = target.searchParams;
    expect(sent.get("code_challenge_method")).toBe("S256");
    const back = new URL(sent.get("redirect_uri")!);
    back.search = new URLSearchParams({ code: user, state: state ?? sent.get("state")! }).toString();
    await route.fulfill({ response, headers: { ...response.headers(), location: back.toString() } });
  });
}

test("publicada no tiene modo local y pide GitHub", async ({ page }) => {
  await page.goto("/proyectos");
  await expect(page).toHaveURL(/\/ingresar$/);
  await expect(page.getByRole("link", { name: "Entrar con GitHub" })).toBeVisible();
  await expect(page.getByText("modo local")).toHaveCount(0);
});

test("entra el usuario permitido, y al salir pierde el acceso", async ({ page, context }) => {
  await githubAnswers(page, "duena");
  await page.goto("/ingresar");
  await page.getByRole("link", { name: "Entrar con GitHub" }).click();
  await expect(page.getByRole("heading", { name: "¿Qué hacemos hoy?" })).toBeVisible();

  const cookie = (await context.cookies()).find((c) => c.name === "tam_session")!;
  expect(cookie.httpOnly).toBe(true);
  await page.getByRole("button", { name: "Salir" }).click();
  await expect(page).toHaveURL(/\/ingresar$/);
  // La sesión se borró en el servidor: la cookie vieja ya no sirve.
  await context.addCookies([cookie]);
  await page.goto("/");
  await expect(page).toHaveURL(/\/ingresar$/);
});

test("rechaza a otro usuario de GitHub", async ({ page }) => {
  await githubAnswers(page, "intruso");
  await page.goto("/ingresar");
  await page.getByRole("link", { name: "Entrar con GitHub" }).click();
  await expect(page.getByText("no tiene permiso para entrar")).toBeVisible();
  await page.goto("/");
  await expect(page).toHaveURL(/\/ingresar$/);
});

test("rechaza una vuelta de GitHub que no empezó acá", async ({ page }) => {
  await githubAnswers(page, "duena", "otro-estado");
  await page.goto("/ingresar");
  await page.getByRole("link", { name: "Entrar con GitHub" }).click();
  await expect(page.getByText("No se pudo completar el ingreso")).toBeVisible();
});
