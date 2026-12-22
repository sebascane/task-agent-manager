"use client";

import { useState } from "react";
import { addTasks } from "@/app/actions";
import type { Project } from "@/lib/data";
import { estimate, formatTokens, suggest, sum } from "@/lib/estimate";
import { main, type MoneyView } from "@/lib/money";
import { splitTasks } from "@/lib/tasks";
import { useAction } from "./toasts";

export function Composer({ projects, initial, view }: { projects: Project[]; initial?: string; view: MoneyView }) {
  const [text, setText] = useState("");
  const [picked, setPicked] = useState(initial);
  const { run, pending } = useAction();
  const project = projects.find((p) => p.id === picked) ?? projects[0];

  const titles = splitTasks(text);
  const total = sum(titles.map((t) => estimate(t, suggest(t).tier)));

  function add() {
    if (!titles.length || pending) return;
    run(() => addTasks({ projectId: project.id, text }), {
      then: () => setText(""),
      success: { text: titles.length === 1 ? "Tarea agregada" : `${titles.length} tareas agregadas` },
    });
  }

  return (
    <div className="panel stack">
      <textarea
        id="nueva"
        rows={3}
        aria-label="Tareas nuevas, una por línea"
        placeholder="Por ejemplo: corregir el menú del celular"
        value={text}
        autoFocus={Boolean(initial)}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            add();
          }
        }}
      />
      <div className="row" role="group" aria-label="Proyecto">
        <span className="mute sm">Para</span>
        {projects.map((p) => (
          <button
            key={p.id}
            type="button"
            className="chip"
            aria-pressed={p.id === project.id}
            onClick={() => setPicked(p.id)}
          >
            <span className="dot" style={{ background: p.color }} />
            <span className="wordy">{p.name}</span>
          </button>
        ))}
      </div>
      <div className="row between">
        <p className="mute sm num grow" aria-live="polite">
          {titles.length
            ? `Costaría hasta ${main(total.micros[1], view)} (${formatTokens(total.tokens[1])} tokens)`
            : "Una tarea por línea. Podés pegar una lista entera."}
        </p>
        <button type="button" className="btn pri" disabled={!titles.length || pending} onClick={add}>
          {titles.length > 1 ? `Agregar ${titles.length}` : "Agregar"}
        </button>
      </div>
    </div>
  );
}
