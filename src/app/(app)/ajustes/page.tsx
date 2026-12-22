import type { Metadata } from "next";
import { CapSettings } from "@/components/cap-settings";
import { CurrencySettings } from "@/components/currency-settings";
import { KeySettings } from "@/components/key-settings";
import { getDb } from "@/db";
import { requireUser } from "@/lib/auth";
import { monthUsage } from "@/lib/budget";
import { keyInfo } from "@/lib/data";
import { getSettings } from "@/lib/rates";

export const metadata: Metadata = { title: "Ajustes" };

export default async function SettingsPage() {
  const user = await requireUser();
  const [money, key, usage] = await Promise.all([
    getSettings(),
    keyInfo("anthropic"),
    getDb().then(monthUsage),
  ]);
  const view = { base: money.base, second: money.second, rates: money.rates };
  const format = new Intl.DateTimeFormat("es", {
    dateStyle: "long", timeStyle: "short", timeZone: process.env.APP_TIMEZONE || "America/Asuncion",
  });

  return (
    <main className="wrap main narrow">
      <h1>Ajustes</h1>
      <CurrencySettings
        base={money.base}
        second={money.second}
        info={money.info.map((r) => ({
          currency: r.currency,
          mode: r.mode,
          value: r.mode === "manual" ? r.manual : r.auto,
          updated: r.autoAt ? format.format(r.autoAt) : null,
        }))}
      />
      <CapSettings
        key={`${money.base}-${money.monthlyCapMicros}`}
        capMicros={money.monthlyCapMicros}
        usedMicros={usage.total.spent + usage.total.reserved}
        view={view}
      />
      <KeySettings saved={key && { last4: key.last4, updated: format.format(key.updatedAt) }} />
      <p className="mute sm">
        {user.local ? "Entraste en modo local, sin cuenta de GitHub." : `Entraste con GitHub como ${user.login}.`}
      </p>
    </main>
  );
}
