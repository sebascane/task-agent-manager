"use client";

import { useState } from "react";
import { deleteKey, saveKey } from "@/app/actions";
import { useAction } from "./toasts";

export function KeySettings({ saved }: { saved: { last4: string; updated: string } | null }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const [asking, setAsking] = useState(false);
  const { run, pending } = useAction();
  const showForm = !saved || editing;

  return (
    <section className="panel stack">
      <h2>Clave de Anthropic</h2>
      <p className="mute sm">
        La van a usar los agentes a partir de la próxima etapa. Se guarda cifrada y no se vuelve a mostrar.
      </p>
      {saved && (
        <p className="num">
          Guardada, termina en <b>{saved.last4}</b>. <span className="mute sm">{saved.updated}</span>
        </p>
      )}
      {showForm && (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => saveKey(value), {
              then: () => {
                setValue("");
                setEditing(false);
              },
              success: { text: "Clave guardada y cifrada" },
            });
          }}
        >
          <label className="lab" htmlFor="clave">{saved ? "Clave nueva" : "Clave de API"}</label>
          <input
            id="clave" type="password" autoComplete="off" spellCheck={false} placeholder="sk-ant-…"
            value={value} onChange={(e) => setValue(e.target.value)}
          />
          <div className="row">
            <button className="btn pri" disabled={pending || !value.trim()}>Guardar clave</button>
            {saved && (
              <button type="button" className="btn" onClick={() => { setValue(""); setEditing(false); }}>
                Cancelar
              </button>
            )}
          </div>
        </form>
      )}
      {saved && !editing && (asking ? (
        <div className="row">
          <span>¿Borrar la clave guardada?</span>
          <button
            type="button" className="link danger" disabled={pending}
            onClick={() => run(() => deleteKey(), { then: () => setAsking(false), success: { text: "Clave borrada" } })}
          >
            Sí, borrar
          </button>
          <button type="button" className="link" onClick={() => setAsking(false)}>No, conservarla</button>
        </div>
      ) : (
        <div className="row">
          <button type="button" className="btn" onClick={() => setEditing(true)}>Cambiar clave</button>
          <button type="button" className="link danger" onClick={() => setAsking(true)}>Borrar clave</button>
        </div>
      ))}
    </section>
  );
}
