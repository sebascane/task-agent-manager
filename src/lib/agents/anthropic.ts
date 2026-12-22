import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { providerSetup, secrets } from "@/db/schema";
import { decrypt } from "@/lib/crypto";
import { MODELS } from "@/lib/estimate";
import { ProviderError, type AgentProvider, type Snapshot } from "./provider";

const SYSTEM = `Trabajás por tu cuenta en una tarea que te encargó una persona. No hay nadie mirando mientras trabajás, así que no hagas preguntas: si falta un dato, elegí lo más razonable y contalo al final.

Los archivos que entregues van en /mnt/session/outputs/.

No tenés acceso a sus repositorios, cuentas ni bases de datos, y tampoco a páginas web. Si la tarea los necesita, avanzá con lo que se pueda hacer sin ellos y decí claramente qué quedó sin hacer. No inventes datos ni resultados.

Terminá con un mensaje breve en el idioma de la tarea: qué hiciste, qué archivos dejaste y qué queda pendiente.`;

// Cambiar la configuración de arriba o de abajo pide un nombre nuevo, para que se cree otra vez.
const ENVIRONMENT = "environment-v1";
const AGENT = "agent-v1";

const usd = (cents: number) => ({
  type: "limit" as const,
  max_list_cost: { amount: String(cents), currency: "USD" as const },
});

async function getClient(): Promise<Anthropic> {
  const db = await getDb();
  const [row] = await db.select().from(secrets).where(eq(secrets.provider, "anthropic"));
  if (!row) throw new ProviderError("Falta tu clave de Anthropic. Cargala en Ajustes.");
  let apiKey: string;
  try {
    apiKey = decrypt(row.ciphertext, "anthropic");
  } catch (error) {
    throw new ProviderError("No pude descifrar tu clave de Anthropic. Volvé a cargarla en Ajustes.", false, { cause: error });
  }
  return new Anthropic({
    apiKey,
    // Solo la clave guardada: que no se mezcle otra credencial de la computadora.
    authToken: null,
    timeout: 20_000,
    logLevel: "off",
  });
}

/** Crea algo en la cuenta la primera vez y después usa siempre el mismo. */
async function once(name: string, create: () => Promise<{ id: string }>): Promise<string> {
  const db = await getDb();
  const [row] = await db.select().from(providerSetup).where(eq(providerSetup.name, name));
  if (row) return row.externalId;
  const { id } = await create();
  await db.insert(providerSetup).values({ name, externalId: id });
  return id;
}

function translate(error: unknown): unknown {
  const as = (message: string, missing = false) => new ProviderError(message, missing, { cause: error });
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
    return as("Anthropic rechazó tu clave. Revisala en Ajustes.");
  }
  if (error instanceof Anthropic.NotFoundError) {
    return as(
      "Anthropic no encuentra este trabajo con la clave actual. Si cambiaste de cuenta, puede seguir en la otra hasta llegar a su tope.",
      true,
    );
  }
  if (error instanceof Anthropic.RateLimitError) {
    return as("Anthropic está recibiendo demasiados pedidos tuyos. Probá en un minuto.");
  }
  if (error instanceof Anthropic.BadRequestError) return as(`Anthropic no aceptó el pedido: ${error.message}`);
  return error;
}

async function call<T>(action: (client: Anthropic) => Promise<T>): Promise<T> {
  try {
    return await action(await getClient());
  } catch (error) {
    throw translate(error);
  }
}

export const anthropicProvider: AgentProvider = {
  open: ({ runId, title, tier, capCents }) =>
    call(async (client) => {
      const environment = await once(ENVIRONMENT, () =>
        client.beta.environments.create({
          name: `task-agent-manager ${ENVIRONMENT} ${runId.slice(0, 8)}`,
          // Sin salida a internet, salvo para instalar paquetes.
          config: { type: "cloud", networking: { type: "limited", allow_package_managers: true } },
        }),
      );
      const agent = await once(AGENT, () =>
        client.beta.agents.create({
          name: "Task Agent Manager",
          model: MODELS.mid.id,
          system: SYSTEM,
          tools: [
            {
              type: "agent_toolset_20260401",
              // Trabaja en un contenedor aislado, sin credenciales: no hay nada tuyo que pueda tocar.
              default_config: { enabled: true, permission_policy: { type: "always_allow" } },
              configs: [
                { name: "web_fetch", enabled: false },
                { name: "web_search", enabled: false },
              ],
            },
          ],
        }),
      );
      const session = await client.beta.sessions.create({
        agent: { type: "agent_with_overrides", id: agent, model: { id: MODELS[tier].id, effort: "medium" } },
        environment_id: environment,
        budget: usd(capCents),
        // Con herramientas asíncronas el gasto puede pasarse más del tope.
        async_tools: { type: "disabled" },
        title: title.slice(0, 200),
        metadata: { run_id: runId },
      });
      return session.id;
    }),

  send: (sessionId, text) =>
    call(async (client) => {
      await client.beta.sessions.events.send(
        sessionId,
        { events: [{ type: "user.message", content: [{ type: "text", text }] }] },
        // Repetirlo después de un corte podría encargar el trabajo dos veces.
        { maxRetries: 0 },
      );
    }),

  follow: (sessionId) =>
    call(async (client): Promise<Snapshot> => {
      const session = await client.beta.sessions.retrieve(sessionId);
      const u = session.usage;
      const costCents = u.list_cost ? Number(u.list_cost.amount) : 0;
      const tokens =
        (u.input_tokens ?? 0) +
        (u.output_tokens ?? 0) +
        (u.cache_read_input_tokens ?? 0) +
        (u.cache_creation?.ephemeral_5m_input_tokens ?? 0) +
        (u.cache_creation?.ephemeral_1h_input_tokens ?? 0);
      const base = { costCents, tokens, message: null };
      if (session.status === "running" || session.status === "rescheduling") return { ...base, state: "running" };

      const { data: events } = await client.beta.sessions.events.list(sessionId, {
        order: "desc",
        limit: 50,
        types: ["session.status_idle", "session.error", "agent.message", "user.message"],
      });
      const answer = events.find((e) => e.type === "agent.message");
      const message =
        answer?.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n").trim() || null;
      const known = { ...base, message };
      const problem = events.find((e) => e.type === "session.error")?.error.message;

      if (session.status === "terminated") {
        return problem
          ? { ...known, state: "failed", error: problem }
          : { ...known, state: "stopped", stopId: "terminated", reason: "finished" };
      }
      const idle = events.find((e) => e.type === "session.status_idle");
      if (!idle) {
        // Recién mandado, el pedido puede estar en la fila sin que la sesión haya arrancado.
        return { ...known, state: events.some((e) => e.type === "user.message") ? "running" : "unsent" };
      }
      switch (idle.stop_reason.type) {
        case "end_turn":
          return { ...known, state: "stopped", stopId: idle.id, reason: "finished" };
        case "budget_reached":
          return { ...known, state: "stopped", stopId: idle.id, reason: "cap" };
        case "refusal":
          return { ...known, state: "failed", error: "El modelo no quiso hacer esta tarea." };
        case "requires_action":
          return { ...known, state: "failed", error: "El agente pidió un permiso que la aplicación no da." };
        default:
          return { ...known, state: "failed", error: problem ?? "El agente falló después de varios intentos." };
      }
    }),

  interrupt: (sessionId) =>
    call(async (client) => {
      await client.beta.sessions.events.send(sessionId, { events: [{ type: "user.interrupt" }] });
    }),

  setCap: (sessionId, capCents) =>
    call(async (client) => {
      await client.beta.sessions.update(sessionId, { budget: usd(capCents) });
    }),

  files: (sessionId) =>
    call(async (client) => {
      const page = await client.beta.files.list({ scope_id: sessionId, betas: ["managed-agents-2026-04-01"] });
      return page.data
        .filter((f) => f.downloadable)
        .map((f) => ({ id: f.id, name: f.filename, size: f.size_bytes }));
    }),

  download: (fileId) => call(async (client) => client.beta.files.download(fileId)),
};
