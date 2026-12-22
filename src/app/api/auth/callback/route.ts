import { NextResponse, type NextRequest } from "next/server";
import { createSession } from "@/lib/auth";
import { appUrl, fetchLogin, githubConfig } from "@/lib/github";

export async function GET(request: NextRequest) {
  const finish = (path: string) => {
    const response = NextResponse.redirect(`${appUrl()}${path}`);
    response.cookies.set("tam_oauth", "", { path: "/api/auth", maxAge: 0 });
    return response;
  };

  const config = githubConfig();
  const query = request.nextUrl.searchParams;
  const [state, verifier] = request.cookies.get("tam_oauth")?.value.split(".") ?? [];
  const code = query.get("code");
  if (!config || !code || !state || !verifier || query.get("state") !== state) {
    return finish("/ingresar?error=fallo");
  }

  let login: string;
  try {
    login = await fetchLogin(config, code, verifier);
  } catch (error) {
    console.error("Falló el ingreso con GitHub:", error instanceof Error ? error.message : error);
    return finish("/ingresar?error=fallo");
  }
  if (login.toLowerCase() !== config.allowedLogin) return finish("/ingresar?error=usuario");

  await createSession(login);
  return finish("/");
}
