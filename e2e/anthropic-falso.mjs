/**
 * Imita la parte de Claude Managed Agents que usa la aplicación, incluido el corte al llegar al
 * tope. No hay ningún modelo detrás: el "trabajo" es un gasto que sube solo.
 */
import { createServer } from "node:http";

const TICK_MS = Number(process.env.TICK_MS || 500);
const sessions = new Map();
const requests = [];
let counter = 0;
const newId = (prefix) => `${prefix}_${String(++counter).padStart(4, "0")}`;

/** Cuántos centavos cuesta terminar cada tarea. */
const needs = (title) => (/galer/i.test(title) ? 90 : 4);

const answer = (title) => `Terminé: ${title}

Dejé el resultado en resultado.md. No pude probarlo en tu proyecto porque no tengo acceso a él.

(Respuesta simulada para pruebas.)`;

function push(session, event) {
  session.events.push({ id: newId("sevt"), processed_at: new Date().toISOString(), ...event });
}
const say = (session, text) => push(session, { type: "agent.message", content: [{ type: "text", text }] });
function stop(session, type) {
  session.status = "idle";
  push(session, { type: "session.status_idle", stop_reason: { type } });
}

setInterval(() => {
  for (const s of sessions.values()) {
    if (s.status !== "running") continue;
    if (/falla/i.test(s.title)) {
      push(s, { type: "session.error", error: { type: "unknown_error", message: "Falla simulada", retry_status: { type: "terminal" } } });
      stop(s, "retries_exhausted");
      continue;
    }
    s.cost = Math.min(s.cost + Math.max(1, Math.round(s.needs / 45)), s.cap, s.needs);
    if (s.cost >= s.needs) {
      s.done = true;
      say(s, answer(s.title));
      stop(s, "end_turn");
    } else if (s.cost >= s.cap) {
      say(s, "Armé la estructura y me falta completar los textos.");
      stop(s, "budget_reached");
    }
  }
}, TICK_MS);

const view = (s) => ({
  id: s.id, type: "session", status: s.status, title: s.title,
  usage: {
    input_tokens: s.cost * 3000, output_tokens: s.cost * 800, cache_read_input_tokens: s.cost * 900,
    list_cost: { amount: String(s.cost), currency: "USD" },
  },
  budget: { type: "limit", max_list_cost: { amount: String(s.cap), currency: "USD" } },
});

const cents = (budget) => {
  const { amount, currency } = budget?.max_list_cost ?? {};
  return budget?.type === "limit" && currency === "USD" && /^[1-9]\d*$/.test(amount) ? Number(amount) : null;
};

function handle(method, path, query, body) {
  const bad = (message) => [400, { type: "error", error: { type: "invalid_request_error", message } }];
  if (method === "POST" && path === "/v1/environments") return [200, { id: newId("env"), ...body }];
  if (method === "POST" && path === "/v1/agents") return [200, { id: newId("agent"), version: 1, ...body }];
  if (method === "POST" && path === "/v1/sessions") {
    const cap = cents(body.budget);
    if (!cap) return bad("budget");
    const s = {
      id: newId("sesn"), title: body.title, cap, cost: 0, needs: needs(body.title), status: "idle", events: [], done: false,
    };
    sessions.set(s.id, s);
    return [200, view(s)];
  }
  if (path === "/v1/files" && method === "GET") {
    const s = sessions.get(query.get("scope_id"));
    const data = s?.done
      ? [{ id: `file_${s.id}`, type: "file", filename: "resultado.md", size_bytes: 40, downloadable: true }]
      : [];
    return [200, { data, has_more: false }];
  }
  if (/^\/v1\/files\/[^/]+\/content$/.test(path)) return [200, "# Resultado\n\nArchivo simulado.\n"];

  const [, id, rest] = path.match(/^\/v1\/sessions\/([^/]+)(\/events)?$/) ?? [];
  const s = sessions.get(id);
  if (!s) return [404, { type: "error", error: { type: "not_found_error", message: "not found" } }];
  if (!rest && method === "GET") return [200, view(s)];
  if (!rest) {
    const cap = cents(body.budget);
    if (!cap || cap <= s.cost) return bad("budget");
    const waiting = s.cost >= s.cap;
    s.cap = cap;
    if (waiting) s.status = "running";
    return [200, view(s)];
  }
  if (method === "GET") {
    const types = query.getAll("types[]").concat(query.getAll("types"));
    const data = s.events.filter((e) => !types.length || types.includes(e.type));
    return [200, { data: query.get("order") === "desc" ? data.toReversed() : data, next_page: null }];
  }
  for (const event of body.events) {
    if (event.type === "user.interrupt") {
      if (s.status === "running") stop(s, "end_turn");
    } else {
      if (s.cost >= s.cap) return bad("budget reached");
      push(s, event);
      s.status = "running";
    }
  }
  return [200, { data: [] }];
}

createServer(async (request, response) => {
  const url = new URL(request.url, "http://localhost");
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : undefined;
  const key = String(request.headers.authorization).replace("Bearer ", "");
  let [status, content] = [200, requests];
  if (url.pathname !== "/pedidos") {
    requests.push({ method: request.method, path: url.pathname, body });
    [status, content] =
      !key.startsWith("sk-ant-") || key.includes("rechazada")
        ? [401, { type: "error", error: { type: "authentication_error", message: "invalid key" } }]
        : !url.pathname.endsWith("/content") && !String(request.headers["anthropic-beta"]).includes("managed-agents-2026-04-01")
          ? [400, { type: "error", error: { type: "invalid_request_error", message: "beta" } }]
          : handle(request.method, url.pathname, url.searchParams, body);
  }
  const text = typeof content === "string";
  response.writeHead(status, { "Content-Type": text ? "application/octet-stream" : "application/json" });
  response.end(text ? content : JSON.stringify(content));
}).listen(Number(process.env.PORT || 3198), "127.0.0.1");
