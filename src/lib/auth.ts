import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { eq, lt } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getDb } from "@/db";
import { sessions } from "@/db/schema";
import { appUrl, githubConfig } from "./github";

const COOKIE = "tam_session";
const DAYS = 30;

const hash = (token: string) => createHash("sha256").update(token).digest("hex");

/**
 * Entrar sin GitHub, para probar en la propia computadora. Solo existe en desarrollo,
 * si GitHub no está configurado y si se abre desde la misma máquina.
 */
export async function localAccessAllowed(): Promise<boolean> {
  if (process.env.NODE_ENV !== "development" || githubConfig()) return false;
  const host = (await headers()).get("host") ?? "";
  return /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host);
}

export async function createSession(login: string, local = false): Promise<void> {
  const db = await getDb();
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + DAYS * 86_400_000);
  await db.delete(sessions).where(lt(sessions.expiresAt, new Date()));
  await db.insert(sessions).values({ tokenHash: hash(token), login, local, expiresAt });
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: appUrl().startsWith("https://"),
    path: "/",
    expires: expiresAt,
  });
}

export async function destroySession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await (await getDb()).delete(sessions).where(eq(sessions.tokenHash, hash(token)));
  jar.delete(COOKIE);
}

/** Vuelve a comprobar el permiso en cada pedido, así sacar a alguien tiene efecto inmediato. */
export const currentUser = cache(async (): Promise<{ login: string; local: boolean } | null> => {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const db = await getDb();
  const [session] = await db.select().from(sessions).where(eq(sessions.tokenHash, hash(token)));
  if (!session || session.expiresAt <= new Date()) return null;
  const allowed = session.local
    ? await localAccessAllowed()
    : session.login.toLowerCase() === githubConfig()?.allowedLogin;
  return allowed ? { login: session.login, local: session.local } : null;
});

export async function requireUser() {
  return (await currentUser()) ?? redirect("/ingresar");
}
