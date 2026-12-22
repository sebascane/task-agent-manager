"use client";

import { useState } from "react";
import { setTaskRemoved, updateTask } from "@/app/actions";
import type { Project, Task } from "@/lib/data";
import { addDays, dueLabel } from "@/lib/dates";
import { estimate, formatTokens, MODELS, suggest, TIERS } from "@/lib/estimate";
import { equivalent, main, type MoneyView } from "@/lib/money";
import { MAX_TITLE } from "@/lib/tasks";
import { useAction } from "./toasts";

type Props = { task: Task; project: Project; view: MoneyView; today: string };

export function TaskCard({ task, project, view, today }: Props) {
  const [open, setOpen] = useState(false);
  const { run, pending } = useAction();
  const suggestion = suggest(task.title);
  const tier = task.model ?? suggestion.tier;
  const cost = estimate(task.title, tier);
  const change = (c: Parameters<typeof updateTask>[1]) => run(() => updateTask(task.id, c));
  const dues = [
    { label: "Sin fecha", value: null },
    { label: "Hoy", value: today },
    { label: "Mañana", value: addDays(today, 1) },
  ];

  return (
    <article className="task">
      <button type="button" className="task-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>
          <span className="name wordy">{task.title}</span>
          <br />
          <span className="mute sm wordy">
            <span className="dot" style={{ background: project.color }} /> {project.name}
            {task.dueOn && ` · ${dueLabel(task.dueOn, today)}`}
          </span>
        </span>
        <span className="cost num">
          <span className="model">
            {MODELS[tier].name} · {task.model ? "elegido por vos" : "sugerido"}
          </span>{" "}
          <br />
          <span className="sm">hasta {main(cost.micros[1], view)}</span> <br />
          <span className="mute sm">{formatTokens(cost.tokens[1])} tokens</span>
        </span>
      </button>

      {open && (
        <div className="task-body">
          <div className="stack">
            <h3>¿Con qué modelo de Claude?</h3>
            <p className="mute sm">
              Sugiero {MODELS[suggestion.tier].name}. {suggestion.reason}
            </p>
            {TIERS.map((k) => {
              const { micros } = estimate(task.title, k);
              return (
                <button
                  key={k}
                  type="button"
                  className="option"
                  aria-pressed={k === tier}
                  disabled={pending}
                  onClick={() => change({ model: k === suggestion.tier ? null : k })}
                >
                  <span>
                    <b>{MODELS[k].name}</b>
                    {k === suggestion.tier && <span className="suggested">Sugerido</span>}
                    <br />
                    <span className="mute sm">{MODELS[k].text}</span>
                  </span>
                  <span className="cost num sm">
                    {main(micros[0], view)} a {main(micros[1], view)}
                    <br />
                    <span className="mute">{equivalent(micros[1], view)}</span>
                  </span>
                </button>
              );
            })}
          </div>

          <div className="stack">
            <h3>¿Para cuándo?</h3>
            <div className="row">
              {dues.map((d) => (
                <button
                  key={d.label}
                  type="button"
                  className="chip"
                  aria-pressed={task.dueOn === d.value}
                  disabled={pending}
                  onClick={() => change({ dueOn: d.value })}
                >
                  {d.label}
                </button>
              ))}
              <input
                key={task.dueOn ?? ""}
                type="date"
                className="short"
                aria-label="Otra fecha"
                defaultValue={task.dueOn ?? ""}
                // Al escribir el año a mano pasa por fechas a medias: se guarda al salir del campo.
                onBlur={(e) => {
                  const value = e.target.value;
                  if (value && value !== task.dueOn) change({ dueOn: value });
                }}
              />
            </div>
          </div>

          <form
            className="stack"
            action={(form) => change({ title: String(form.get("title")) })}
          >
            <label className="lab" htmlFor={`t-${task.id}`}>Texto de la tarea</label>
            <div className="row">
              <input
                key={task.title}
                id={`t-${task.id}`}
                name="title"
                type="text"
                className="grow"
                style={{ width: "auto" }}
                required
                maxLength={MAX_TITLE}
                defaultValue={task.title}
              />
              <button className="btn" disabled={pending}>Guardar texto</button>
            </div>
          </form>

          <div>
            <button
              type="button"
              className="link danger"
              disabled={pending}
              onClick={() =>
                run(() => setTaskRemoved(task.id, true), {
                  success: { text: "Tarea quitada", undo: () => setTaskRemoved(task.id, false) },
                })
              }
            >
              Quitar tarea
            </button>
          </div>
        </div>
      )}
    </article>
  );
}
