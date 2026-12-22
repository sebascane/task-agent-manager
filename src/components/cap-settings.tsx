"use client";

import { useState } from "react";
import { setMonthlyCap } from "@/app/actions";
import { CURRENCIES, equivalent, main, toField, type MoneyView } from "@/lib/money";
import { useAction } from "./toasts";

type Props = { capMicros: number | null; usedMicros: number; view: MoneyView };

export function CapSettings({ capMicros, usedMicros, view }: Props) {
  const initial = capMicros === null ? "" : toField(capMicros, view);
  const [value, setValue] = useState(initial);
  const { run, pending } = useAction();
  return (
    <section className="panel stack">
      <h2>Máximo por mes</h2>
      <p className="mute sm">
        Entre todos los proyectos. Si una tarea no entra, no empieza. Vacío, solo cuentan los presupuestos
        de cada proyecto.
      </p>
      <form
        className="stack tight"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => setMonthlyCap(value), { success: { text: value.trim() ? "Máximo guardado" : "Sin máximo por mes" } });
        }}
      >
        <label className="lab" htmlFor="maximo">Monto, en {CURRENCIES[view.base].symbol}</label>
        <div className="row">
          <input
            id="maximo" type="text" inputMode="decimal" autoComplete="off" className="num short"
            value={value} onChange={(e) => setValue(e.target.value)}
          />
          <button className="btn pri" disabled={pending || value === initial}>Guardar máximo</button>
        </div>
      </form>
      <p className="mute sm num">
        Gastado o apartado este mes: {main(usedMicros, view)} {equivalent(usedMicros, view)}
      </p>
    </section>
  );
}
