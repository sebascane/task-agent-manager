"use client";

import { useState } from "react";
import { continueAgent, decideResult, finishAgent, pauseAgent, raiseCap } from "@/app/actions";
import type { Project, Run } from "@/lib/data";
import { formatTokens, MODELS } from "@/lib/estimate";
import { equivalent, main, MICROS, toField, type MoneyView } from "@/lib/money";
import { RunFiles } from "./run-files";
import { useAction } from "./toasts";

const LABELS: Record<Run["status"], string> = {
  starting: "Empezando",
  running: "Trabajando",
  pausing: "Pausando",
  paused: "En pausa",
  capped: "Se detuvo en su tope",
  review: "Listo para revisar",
  error: "No pudo terminar",
  approved: "Aprobado",
  discarded: "Descartado",
};

const cents = (n: number) => (n * MICROS) / 100;

export function RunCard({ run, project, view }: { run: Run; project?: Project; view: MoneyView }) {
  const { run: act, pending } = useAction();
  const { status } = run;
  const spent = cents(run.costCents);
  const cap = cents(run.capCents);
  const percent = Math.min(100, Math.round((run.costCents / run.capCents) * 100));
  const near = run.costCents >= run.capCents * 0.8;
  const working = status === "starting" || status === "running" || status === "pausing";
  const stopped = status === "paused" || status === "capped";
  const button = (label: string, action: Parameters<typeof act>[0], style = "btn", success?: string) => (
    <button
      type="button" className={style} disabled={pending}
      onClick={() => act(action, success ? { success: { text: success } } : undefined)}
    >
      {label}
    </button>
  );

  return (
    <article className="panel stack run" data-status={status} aria-label={run.title}>
      <div className="row between top">
        <div className="grow">
          <h3 className="wordy">{run.title}</h3>
          <p className="mute sm wordy">
            <span className="dot" style={{ background: project?.color }} /> {project?.name} · {MODELS[run.model].name}
          </p>
        </div>
        <span className="state">{working && <i aria-hidden />}{LABELS[status]}</span>
      </div>

      <div className="num">
        <p>
          <b className="spent" data-testid="gastado">{main(spent, view)}</b> de {main(cap, view)}
        </p>
        <div
          className="meter" role="progressbar" aria-label="Parte del tope gastada"
          aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} data-near={near}
        >
          <span style={{ width: `${percent}%` }} />
        </div>
        <p className="mute sm">
          {[equivalent(spent, view), `${formatTokens(run.tokens)} tokens`].filter(Boolean).join(" · ")}
        </p>
      </div>

      {working && near && <p className="sm">Ya usó el 80 % del tope. Si llega al final, se detiene y guarda lo hecho.</p>}
      {status === "capped" && <Raise run={run} view={view} />}
      {status === "error" && <p className="bad wordy">{run.error}</p>}

      {(stopped || status === "review" || status === "error") && (
        <Result run={run} open={status === "review"} />
      )}

      <div className="row">
        {(status === "running" || status === "pausing") && (
          <button type="button" className="btn" disabled={pending || status === "pausing"} onClick={() => act(() => pauseAgent(run.id))}>
            Pausar
          </button>
        )}
        {status === "paused" && button("Seguir", () => continueAgent(run.id), "btn pri")}
        {stopped && button("Terminar acá", () => finishAgent(run.id))}
        {status === "review" && (
          <>
            {button("Aprobar", () => decideResult(run.id, true), "btn pri", "Tarea terminada")}
            {button("Descartar", () => decideResult(run.id, false), "btn", "La tarea volvió a tu lista")}
          </>
        )}
        {status === "error" && button("Volver a la lista", () => decideResult(run.id, false), "btn", "La tarea volvió a tu lista")}
      </div>
    </article>
  );
}

function Raise({ run, view }: { run: Run; view: MoneyView }) {
  const { run: act, pending } = useAction();
  const [extra, setExtra] = useState(() => toField(cents(run.capCents), view));
  return (
    <form
      className="stack tight"
      onSubmit={(e) => {
        e.preventDefault();
        act(() => raiseCap(run.id, extra), { success: { text: "El agente sigue trabajando" } });
      }}
    >
      <label className="lab" htmlFor={`x-${run.id}`}>¿Le das más para que siga?</label>
      <div className="row">
        <input
          id={`x-${run.id}`} type="text" inputMode="decimal" autoComplete="off" className="num short"
          required value={extra} onChange={(e) => setExtra(e.target.value)}
        />
        <button className="btn pri" disabled={pending || !extra.trim()}>Agregar y seguir</button>
      </div>
    </form>
  );
}

export function Result({ run, open = false }: { run: Pick<Run, "id" | "result">; open?: boolean }) {
  const [shown, setShown] = useState(open);
  return (
    <details open={open} onToggle={(e) => setShown(e.currentTarget.open)}>
      <summary>Lo que hizo</summary>
      <div className="stack">
        <p className="result wordy">{run.result ?? "Todavía no escribió nada."}</p>
        {shown && <RunFiles runId={run.id} />}
      </div>
    </details>
  );
}
