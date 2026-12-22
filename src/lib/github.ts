import { createHash, randomBytes } from "node:crypto";

/** Datos de la GitHub App. Sin ellos no hay ingreso con GitHub. */
export function githubConfig() {
  const clientId = process.env.GITHUB_CLIENT_ID;
  const clientSecret = process.env.GITHUB_CLIENT_SECRET;
  const allowedLogin = process.env.ALLOWED_GITHUB_LOGIN?.trim().toLowerCase();
  if (!clientId || !clientSecret || !allowedLogin) return null;
  return { clientId, clientSecret, allowedLogin };
}

export function appUrl(): string {
  return (process.env.APP_URL || "http://localhost:3000").replace(/\/+$/, "");
}

const callbackUrl = () => `${appUrl()}/api/auth/callback`;

export function startLogin(clientId: string) {
  const state = randomBytes(32).toString("base64url");
  const verifier = randomBytes(32).toString("base64url");
  const url = new URL("https://github.com/login/oauth/authorize");
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: callbackUrl(),
    state,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
  }).toString();
  return { url: url.toString(), state, verifier };
}

/** Cambia el código por la identidad. El token de GitHub se usa una vez y no se guarda. */
export async function fetchLogin(
  config: { clientId: string; clientSecret: string },
  code: string,
  verifier: string,
): Promise<string> {
  const tokenResponse = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      code,
      code_verifier: verifier,
      redirect_uri: callbackUrl(),
    }),
    signal: AbortSignal.timeout(10_000),
  });
  const { access_token: token } = (await tokenResponse.json()) as { access_token?: string };
  if (!token) throw new Error("GitHub no devolvió un token");

  const userResponse = await fetch("https://api.github.com/user", {
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "User-Agent": "task-agent-manager",
    },
    signal: AbortSignal.timeout(10_000),
  });
  const { login } = (await userResponse.json()) as { login?: string };
  if (!userResponse.ok || !login) throw new Error("GitHub no devolvió el usuario");
  return login;
}
