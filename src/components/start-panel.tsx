"use client";

import Link from "next/link";
import { useState } from "react";
import { startAgent } from "@/app/actions";
import type { Project, Task } from "@/lib/data";
import { estimate, formatTokens, MODELS, suggest } from "@/lib/estimate";
import { CURRENCIES, equivalent, main, parseAmount, toField, toMicros, type MoneyView } from "@/lib/money";
import { useAction } from "./toasts";

type Props = {
  tasks: Task[]; projects: Project[]; view: MoneyView; hasKey: boolean; working: boolean;
  /** Lo que queda este mes para cada proyecto, en millonésimas de dólar. */
  left: Record<string, number>;
};

export function StartPanel(props: Props) {
  const [picked, setPicked] = useState("");
  const task = props.tasks.find((t) => t.id === picked) ?? props.tasks[0];

  if (!props.hasKey) {
    return (
      <div className="panel stack">
        <p>Para que un agente trabaje hace falta tu clave de API de Anthropic.</p>
        <p className="mute sm">Cargarla no gasta nada. Solo se gasta cuando empezás una tarea.</p>
        <Link className="btn" href="/ajustes">Cargar mi clave</Link>
      </div>
    );
  }
  if (!task) return <p className="empty mute">Cuando tengas una tarea, la empezás desde acá.</p>;

  return (
    <div className="panel stack">
      <label className="lab" htmlFor="empezar">¿Con cuál empezamos?</label>
      <select id="empezar" value={task.id} onChange={(e) => setPicked(e.target.value)}>
        {props.tasks.map((t) => (
          <option key={t.id} value={t.id}>
            {t.title}
            {props.projects.length > 1 && ` (${props.projects.find((p) => p.id === t.projectId)?.name})`}
          </option>
        ))}
      </select>
      <StartForm {...props} key={`${task.id}-${task.model}-${task.title}-${props.view.base}`} task={task} />
    </div>
  );
}

function StartForm({ task, projects, view, left, working }: Props & { task: Task }) {
  const tier = task.model ?? suggest(task.title).tier;
  const { micros, tokens } = estimate(task.title, tier);
  const project = projects.find((p) => p.id === task.projectId)!;
  const initial = toField(micros[1], view);
  const [cap, setCap] = useState(initial);
  const [instructions, setInstructions] = useState("");
  const { run, pending } = useAction();

  const amount = parseAmount(cap);
  const chosen = cap === initial ? micros[1] : amount === null ? null : toMicros(amount, view.base, view.rates);
  const room = Math.max(0, left[project.id] ?? 0);

  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => startAgent({ taskId: task.id, cap: cap === initial ? null : cap, instructions }), {
          success: { text: "El agente empezó a trabajar" },
          // Su tarjeta aparece arriba de todo.
          then: () => window.scrollTo({ top: 0 }),
        });
      }}
    >
      <div className="num">
        <p className="mute sm">{MODELS[tier].name}, estimado</p>
        <p className="lab">{main(micros[0], view)} a {main(micros[1], view)}</p>
        <p className="mute sm">hasta {formatTokens(tokens[1])} tokens</p>
      </div>
      <div className="stack tight">
        <label className="lab" htmlFor="tope">Se detiene al gastar, en {CURRENCIES[view.base].symbol}</label>
        <input
          id="tope" type="text" inputMode="decimal" autoComplete="off" required className="num"
          value={cap} onChange={(e) => setCap(e.target.value)}
        />
        <p className="mute sm num">
          {chosen === null
            ? "Escribilo como un número."
            : [equivalent(chosen, view), "Te aviso al 80 %", "El último paso puede pasarse apenas"]
                .filter(Boolean).join(". ") + "."}
        </p>
      </div>
      <div className="stack tight">
        <label className="lab" htmlFor="detalles">Detalles para el agente (opcional)</label>
        <textarea
          id="detalles" rows={3} maxLength={10_000} value={instructions}
          onChange={(e) => setInstructions(e.target.value)}
        />
        <p className="mute sm">
          Trabaja aislado: todavía no ve tus repositorios ni páginas web. Pegá acá lo que necesite.
        </p>
      </div>
      {chosen !== null && chosen > room && (
        <p className="bad sm">Este mes te quedan {main(room, view)} para {project.name}. Bajá el tope.</p>
      )}
      <button className="btn pri" disabled={pending || working || chosen === null || chosen > room}>
        {pending ? "Empezando…" : "Empezar"}
      </button>
      {working && <p className="mute sm">Ya hay un agente trabajando. Por ahora trabaja uno a la vez.</p>}
    </form>
  );
}
