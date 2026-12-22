"use client";

import { useState } from "react";
import { setAutoRate, setCurrencies, setManualRate } from "@/app/actions";
import { CURRENCIES, CURRENCY_CODES, formatNumber, type Currency } from "@/lib/money";
import { useAction } from "./toasts";

type Rate = { currency: Currency; mode: "auto" | "manual"; value: number | null; updated: string | null };
type Props = { base: Currency; second: Currency | null; info: Rate[] };

export function CurrencySettings({ base, second, info }: Props) {
  const { run, pending } = useAction();
  // Si falta la cotización de una moneda recién elegida, su fila aparece igual para cargarla a mano.
  const [tried, setTried] = useState<Currency | null>(null);
  const shown = info.filter((r) => [base, second, tried].includes(r.currency));

  function choose(next: { base: Currency; second: Currency | null }, picked: Currency | null) {
    setTried(picked);
    run(() => setCurrencies(next));
  }

  return (
    <section className="panel stack">
      <h2>Moneda</h2>
      <fieldset>
        <legend className="lab">Moneda principal</legend>
        <div className="row">
          {CURRENCY_CODES.map((c) => (
            <button
              key={c} type="button" className="chip" aria-pressed={c === base} disabled={pending}
              onClick={() => choose({ base: c, second: second === c ? (base === c ? null : base) : second }, c)}
            >
              {CURRENCIES[c].name}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="lab">Mostrar también en</legend>
        <div className="row">
          {[...CURRENCY_CODES.filter((c) => c !== base), null].map((c) => (
            <button
              key={c ?? "none"} type="button" className="chip" aria-pressed={c === second} disabled={pending}
              onClick={() => choose({ base, second: c }, c)}
            >
              {c ? CURRENCIES[c].name : "Ninguna"}
            </button>
          ))}
        </div>
      </fieldset>
      {shown.map((r) => <RateRow key={`${r.currency}-${r.mode}-${r.value}`} rate={r} />)}
      <p className="mute sm">
        Los montos se guardan en dólares, que es como cobra Anthropic. Si cambia la cotización, cambia lo
        que ves en tu moneda. Cotización automática:{" "}
        <a href="https://www.exchangerate-api.com" target="_blank" rel="noreferrer">Rates By Exchange Rate API</a>.
      </p>
    </section>
  );
}

function RateRow({ rate }: { rate: Rate }) {
  const { currency, mode, value, updated } = rate;
  const [manual, setManual] = useState(mode === "manual" || value === null);
  const [text, setText] = useState(
    value === null ? "" : formatNumber(value, value < 100 ? 4 : 2).replace(/,?0+$/, (z) => (z.startsWith(",") ? "" : z)),
  );
  const { run, pending } = useAction();
  const id = `r-${currency}`;
  return (
    <form
      className="stack tight"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => setManualRate(currency, text), { success: { text: "Cotización guardada" } });
      }}
    >
      <label className="lab" htmlFor={id}>1 dólar en {CURRENCIES[currency].name.toLowerCase()}</label>
      <div className="row">
        <input
          id={id} type="text" inputMode="decimal" autoComplete="off" className="short num"
          readOnly={!manual} value={text} onChange={(e) => setText(e.target.value)}
        />
        <button
          type="button" className="chip" aria-pressed={!manual} disabled={pending}
          onClick={() => (mode === "auto" && value !== null ? setManual(false) : run(() => setAutoRate(currency)))}
        >
          Automática
        </button>
        <button type="button" className="chip" aria-pressed={manual} onClick={() => setManual(true)}>
          Manual
        </button>
        {manual && <button className="btn pri" disabled={pending || !text.trim()}>Guardar cotización</button>}
      </div>
      <p className="mute sm">
        {manual
          ? "Escribí cuánto vale un dólar y guardá."
          : `Cotización del ${updated}. Se actualiza una vez por día.${currency === "ARS" ? " Es la oficial, puede diferir de la de mercado." : ""}`}
      </p>
    </form>
  );
}
