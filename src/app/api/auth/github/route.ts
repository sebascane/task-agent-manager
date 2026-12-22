import { NextResponse } from "next/server";
import { appUrl, githubConfig, startLogin } from "@/lib/github";

export const dynamic = "force-dynamic";

export function GET() {
  const config = githubConfig();
  if (!config) return NextResponse.redirect(`${appUrl()}/ingresar`);
  const { url, state, verifier } = startLogin(config.clientId);
  const response = NextResponse.redirect(url);
  response.cookies.set("tam_oauth", `${state}.${verifier}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: appUrl().startsWith("https://"),
    path: "/api/auth",
    maxAge: 600,
  });
  return response;
}
