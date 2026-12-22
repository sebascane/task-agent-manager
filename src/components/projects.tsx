"use client";

import Link from "next/link";
import { useState } from "react";
import { deleteProject, saveProject } from "@/app/actions";
import { COLORS } from "@/lib/colors";
import type { Project, Task } from "@/lib/data";
import {
  CURRENCIES, equivalent, main, parseAmount, toField, toMicros, type MoneyView,
} from "@/lib/money";
import { useAction } from "./toasts";

type Props = {
  projects: Project[]; tasks: Task[]; view: MoneyView; startNew: boolean;
  /** Gastado y apartado este mes por proyecto, en millonésimas de dólar. */
  used: Record<string, number>;
};

export function Projects({ projects, tasks, view, startNew, used }: Props) {
  const [editing, setEditing] = useState<string | null>(startNew ? "new" : null);
  const close = () => setEditing(null);
  const free = COLORS.find((c) => !projects.some((p) => p.color === c.hex)) ?? COLORS[0];

  return (
    <>
      <div className="row between">
        <h1>Proyectos</h1>
        {editing !== "new" && (
          <button type="button" className="btn pri" onClick={() => setEditing("new")}>Nuevo proyecto</button>
        )}
      </div>
      {editing === "new" && <ProjectForm view={view} color={free.hex} close={close} />}
      {projects.length === 0 && editing !== "new" && (
        <p className="empty mute">Todavía no hay proyectos.</p>
      )}
      <div className="cards">
        {projects.map((p) =>
          editing === p.id ? (
            <ProjectForm key={p.id} project={p} view={view} color={p.color} close={close} />
          ) : (
            <ProjectCard
              key={p.id}
              project={p}
              tasks={tasks.filter((t) => t.projectId === p.id)}
              view={view}
              used={used[p.id] ?? 0}
              edit={() => setEditing(p.id)}
            />
          ),
        )}
      </div>
    </>
  );
}

type CardProps = { project: Project; tasks: Task[]; view: MoneyView; used: number; edit: () => void };

function ProjectCard({ project, tasks, view, used, edit }: CardProps) {
  const [asking, setAsking] = useState(false);
  const { run, pending } = useAction();
  const n = tasks.length;
  return (
    <section className="panel stack">
      <h2 className="wordy">
        <span className="dot" style={{ background: project.color, width: 15, height: 15 }} /> {project.name}
      </h2>
      <div className="num">
        <p>{main(project.budgetMicros, view)} por mes</p>
        <p className="mute sm">{equivalent(project.budgetMicros, view)}</p>
        {used > 0 && <p className="sm">Gastado o apartado este mes: {main(used, view)}</p>}
      </div>
      <p className="lab">{n === 0 ? "Sin tareas pendientes" : n === 1 ? "1 tarea pendiente" : `${n} tareas pendientes`}</p>
      {tasks.slice(0, 4).map((t) => <p key={t.id} className="sm wordy">{t.title}</p>)}
      {n > 4 && <p className="mute sm">y {n - 4} más</p>}
      <Link className="btn" href={`/?proyecto=${project.id}`}>Agregar tareas</Link>
      {asking ? (
        <div className="stack">
          <p className="sm">
            ¿Borrar el proyecto{n > 0 && ` y ${n === 1 ? "su tarea" : `sus ${n} tareas`}`}? No se puede deshacer.
          </p>
          <div className="row">
            <button
              type="button"
              className="link danger"
              disabled={pending}
              onClick={() => run(() => deleteProject(project.id), { success: { text: "Proyecto borrado" } })}
            >
              Sí, borrar
            </button>
            <button type="button" className="link" onClick={() => setAsking(false)}>No, conservarlo</button>
          </div>
        </div>
      ) : (
        <div className="row between">
          <button type="button" className="link" onClick={edit}>Editar</button>
          <button type="button" className="link danger" onClick={() => setAsking(true)}>Borrar</button>
        </div>
      )}
    </section>
  );
}

function ProjectForm({ project, view, color: initialColor, close }: { project?: Project; view: MoneyView; color: string; close: () => void }) {
  const currency = CURRENCIES[view.base];
  const initialBudget = project ? toField(project.budgetMicros, view) : "";
  const [name, setName] = useState(project?.name ?? "");
  const [budget, setBudget] = useState(initialBudget);
  const [color, setColor] = useState(initialColor);
  const { run, pending } = useAction();
  const key = project?.id ?? "nuevo";

  const amount = parseAmount(budget);
  const micros = amount === null ? null : toMicros(amount, view.base, view.rates);

  return (
    <form
      className="panel stack"
      style={{ maxWidth: 560, gap: 18 }}
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () =>
            saveProject({
              id: project?.id ?? null,
              name,
              color,
              budget: project && budget === initialBudget ? null : budget,
            }),
          { then: close, success: { text: project ? "Proyecto guardado" : "Proyecto creado" } },
        );
      }}
    >
      <div className="stack tight">
        <label className="lab" htmlFor={`n-${key}`}>Nombre del proyecto</label>
        <input
          id={`n-${key}`} type="text" autoComplete="off" autoFocus required maxLength={80}
          value={name} onChange={(e) => setName(e.target.value)}
        />
      </div>
      <div className="stack tight">
        <label className="lab" htmlFor={`b-${key}`}>Presupuesto por mes, en {currency.symbol}</label>
        <input
          id={`b-${key}`} type="text" inputMode="decimal" autoComplete="off" required className="num"
          placeholder={currency.decimals ? "20" : "100.000"}
          value={budget} onChange={(e) => setBudget(e.target.value)}
        />
        <p className="mute sm num" aria-live="polite">
          {budget.trim() === ""
            ? "La moneda se cambia en Ajustes."
            : micros === null
              ? "Escribilo como un número, por ejemplo 100.000 o 16,50."
              : [
                  main(micros, view),
                  equivalent(micros, view),
                  view.base !== "USD" && view.second !== "USD" && equivalent(micros, { ...view, second: "USD" }),
                ].filter(Boolean).join(" ")}
        </p>
      </div>
      <fieldset>
        <legend className="lab">Color</legend>
        <div className="row">
          {COLORS.map((c) => (
            <button
              key={c.hex} type="button" className="swatch" aria-label={c.name}
              aria-pressed={c.hex === color} style={{ background: c.hex }} onClick={() => setColor(c.hex)}
            />
          ))}
        </div>
      </fieldset>
      <div className="row">
        <button className="btn pri" disabled={pending || !name.trim() || micros === null}>
          {project ? "Guardar" : "Crear proyecto"}
        </button>
        <button type="button" className="btn" onClick={close}>Cancelar</button>
      </div>
    </form>
  );
}
