import { after } from "next/server";
import { signOut } from "@/app/actions";
import { Nav } from "@/components/nav";
import { ThemeButton } from "@/components/theme-button";
import { Toasts } from "@/components/toasts";
import { Watcher } from "@/components/watcher";
import { requireUser } from "@/lib/auth";
import { isWorking } from "@/lib/data";
import { getSettings, refreshRates } from "@/lib/rates";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  await requireUser();
  const [{ stale }, working] = await Promise.all([getSettings(), isWorking()]);
  // No frena la pantalla: la cotización nueva se ve en la próxima carga.
  if (stale) after(refreshRates);

  return (
    <Toasts>
      <header className="wrap bar">
        <span className="brand">Task Agent Manager</span>
        <Nav />
        <ThemeButton />
        <form action={signOut}>
          <button className="link">Salir</button>
        </form>
      </header>
      {children}
      {working && <Watcher />}
    </Toasts>
  );
}
