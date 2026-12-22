"use client";

import { useEffect, useState } from "react";
import type { RunFile } from "@/lib/agents/provider";

const size = (bytes: number) =>
  bytes < 1024 ? `${bytes} B` : bytes < 1024 ** 2 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 ** 2).toFixed(1).replace(".", ",")} MB`;

export function RunFiles({ runId }: { runId: string }) {
  const [files, setFiles] = useState<RunFile[] | "error" | null>(null);

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function load(retry: boolean) {
      try {
        const response = await fetch(`/api/trabajos/${runId}/archivos`);
        if (!response.ok) throw new Error();
        const list: RunFile[] = await response.json();
        if (!active) return;
        setFiles(list);
        // Recién terminado, el proveedor tarda unos segundos en listar lo que dejó el agente.
        if (retry) timer = setTimeout(() => load(false), 4000);
      } catch {
        if (active) setFiles("error");
      }
    }
    load(true);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [runId]);

  if (files === null) return <p className="mute sm">Buscando archivos…</p>;
  if (files === "error") return <p className="mute sm">No pude traer la lista de archivos.</p>;
  if (!files.length) return <p className="mute sm">No dejó archivos.</p>;
  return (
    <ul className="files">
      {files.map((f) => (
        <li key={f.id}>
          <a className="wordy" href={`/api/trabajos/${runId}/archivos/${encodeURIComponent(f.id)}`} download>
            {f.name}
          </a>{" "}
          <span className="mute sm num">{size(f.size)}</span>
        </li>
      ))}
    </ul>
  );
}
