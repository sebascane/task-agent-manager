import "@fontsource-variable/hanken-grotesk/wght.css";
import "./globals.css";
import type { Metadata } from "next";
import { cookies } from "next/headers";

export const metadata: Metadata = {
  title: { default: "Task Agent Manager", template: "%s · Task Agent Manager" },
  description: "Organizá tareas para agentes de IA y controlá cuánto gastan.",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const saved = (await cookies()).get("theme")?.value;
  const theme = saved === "dark" || saved === "light" ? saved : undefined;
  return (
    // El botón de tema cambia este atributo sin pasar por React.
    <html lang="es" data-theme={theme} suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
