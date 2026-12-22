"use client";

import { createContext, useCallback, useContext, useEffect, useState, useTransition } from "react";
import type { Result } from "@/app/actions";

type Toast = { text: string; undo?: () => Promise<Result> };
const Context = createContext<(toast: Toast) => void>(() => {});

export function Toasts({ children }: { children: React.ReactNode }) {
  const [toast, setToast] = useState<Toast | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 8000);
    return () => clearTimeout(timer);
  }, [toast]);

  const undo = toast?.undo;
  return (
    <Context value={setToast}>
      {children}
      <div role="status">
        {toast && (
          <div className="toast">
            <span>{toast.text}</span>
            <button
              type="button"
              disabled={pending}
              onClick={() =>
                undo
                  ? start(async () => {
                      const result = await undo();
                      setToast(result.ok ? null : { text: result.error });
                    })
                  : setToast(null)
              }
            >
              {undo ? "Deshacer" : "Cerrar"}
            </button>
          </div>
        )}
      </div>
    </Context>
  );
}

export const useToast = () => useContext(Context);

/** Ejecuta una acción del servidor y avisa si falla. */
export function useAction() {
  const show = useContext(Context);
  const [pending, start] = useTransition();
  const run = useCallback(
    (action: () => Promise<Result>, options?: { success?: Toast; then?: () => void }) =>
      start(async () => {
        try {
          const result = await action();
          if (!result.ok) return show({ text: result.error });
          options?.then?.();
          if (options?.success) show(options.success);
        } catch {
          show({ text: "No se pudo guardar. Revisá la conexión y probá de nuevo." });
        }
      }),
    [show],
  );
  return { run, pending };
}
