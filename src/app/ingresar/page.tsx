import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { enterLocally } from "@/app/actions";
import { currentUser, localAccessAllowed } from "@/lib/auth";
import { githubConfig } from "@/lib/github";

export const metadata: Metadata = { title: "Ingresar" };

const ERRORS: Record<string, string> = {
  usuario: "Ese usuario de GitHub no tiene permiso para entrar acá.",
  fallo: "No se pudo completar el ingreso con GitHub. Probá de nuevo.",
};

export default async function SignIn({ searchParams }: PageProps<"/ingresar">) {
  if (await currentUser()) redirect("/");
  const { error } = await searchParams;
  const message = typeof error === "string" ? ERRORS[error] : undefined;
  const local = await localAccessAllowed();

  return (
    <main className="door">
      <div className="head">
        <h1>Task Agent Manager</h1>
        <p className="mute lead">Organizá tareas para agentes de IA y controlá cuánto gastan.</p>
      </div>
      {message && <p className="bad" role="alert">{message}</p>}
      {githubConfig() ? (
        // Es una ruta que redirige a GitHub, no una página: por eso no usa <Link>.
        <a className="btn pri" href="/api/auth/github">Entrar con GitHub</a>
      ) : local ? (
        <form action={enterLocally} className="stack">
          <button className="btn pri">Entrar en modo local</button>
          <p className="mute sm">
            Solo funciona en esta computadora. Para publicar la aplicación hay que configurar el ingreso
            con GitHub, como explica el archivo README.
          </p>
        </form>
      ) : (
        <p>
          Falta configurar el ingreso con GitHub. Completá <code>GITHUB_CLIENT_ID</code>,{" "}
          <code>GITHUB_CLIENT_SECRET</code> y <code>ALLOWED_GITHUB_LOGIN</code>, como explica el archivo README.
        </p>
      )}
    </main>
  );
}
