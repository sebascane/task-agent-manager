"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useToast } from "./toasts";

const EVERY_MS = 2500;

/**
 * Pregunta cómo va el agente mientras trabaja. Es solo para mostrarlo: el tope lo hace cumplir
 * Anthropic, aunque la aplicación esté cerrada.
 */
export function Watcher() {
  const router = useRouter();
  const show = useToast();

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let active = true;
    let told: string | null = null;
    async function look() {
      let problem: string | null = null;
      try {
        const response = await fetch("/api/seguimiento", { method: "POST" });
        if (response.status === 401) return router.refresh();
        if (!response.ok) throw new Error();
        const news: { notices: string[]; changed: boolean; problem: string | null } = await response.json();
        problem = news.problem;
        // Se avisa aunque la persona haya cambiado de página en el medio.
        for (const text of news.notices) show({ text });
        if (news.changed) router.refresh();
      } catch {
        problem = "No pude actualizar el gasto. Vuelvo a intentar.";
      }
      if (!active) return;
      if (problem && problem !== told) show({ text: problem });
      told = problem;
      timer = setTimeout(look, EVERY_MS);
    }
    look();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [router, show]);

  return null;
}
