import type { Tier } from "@/lib/estimate";

export type RunFile = { id: string; name: string; size: number };

/** Estado de una sesión del proveedor, ya traducido a lo que entiende la aplicación. */
export type Snapshot = {
  costCents: number;
  tokens: number;
  /** Último mensaje del agente. */
  message: string | null;
} & (
  | { state: "running" }
  /** La sesión existe, pero el pedido nunca llegó. */
  | { state: "unsent" }
  | { state: "stopped"; stopId: string; reason: "finished" | "cap" }
  | { state: "failed"; error: string }
);

/** Lo que la aplicación le pide a cualquier proveedor de agentes. Sumar otro es escribir otra de estas piezas. */
export interface AgentProvider {
  /** Prepara la sesión con su tope. Todavía no gasta. */
  open(input: { runId: string; title: string; tier: Tier; capCents: number }): Promise<string>;
  /** Manda un pedido: desde acá el agente trabaja y gasta. */
  send(sessionId: string, text: string): Promise<void>;
  follow(sessionId: string): Promise<Snapshot>;
  interrupt(sessionId: string): Promise<void>;
  /** Cambia el tope. Si estaba detenida por llegar al anterior, sigue sola. */
  setCap(sessionId: string, capCents: number): Promise<void>;
  files(sessionId: string): Promise<RunFile[]>;
  download(fileId: string): Promise<Response>;
}

/**
 * El proveedor rechazó el pedido: es seguro que no se hizo, y el texto se puede mostrar.
 * Cualquier otro error (un corte, por ejemplo) deja la duda de si llegó.
 */
export class ProviderError extends Error {
  constructor(message: string, readonly missing = false, options?: ErrorOptions) {
    super(message, options);
  }
}
