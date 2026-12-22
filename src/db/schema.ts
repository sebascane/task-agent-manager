import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  date,
  doublePrecision,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const when = (name: string) => timestamp(name, { withTimezone: true });

/** Una sola fila: la aplicación es de una sola persona. */
export const settings = pgTable(
  "settings",
  {
    id: integer("id").primaryKey().default(1),
    baseCurrency: text("base_currency").notNull().default("USD"),
    secondCurrency: text("second_currency"),
    /** Máximo por mes entre todos los proyectos. Vacío: solo rigen los presupuestos de cada uno. */
    monthlyCapMicros: bigint("monthly_cap_micros", { mode: "number" }),
    ratesTriedAt: when("rates_tried_at"),
  },
  (t) => [check("settings_single_row", sql`${t.id} = 1`)],
);

/** Cuántas unidades de cada moneda vale un dólar. */
export const rates = pgTable("rates", {
  currency: text("currency").primaryKey(),
  mode: text("mode", { enum: ["auto", "manual"] }).notNull().default("auto"),
  autoRate: doublePrecision("auto_rate"),
  /** Fecha de la cotización según quien la publica. */
  autoAt: when("auto_at"),
  manualRate: doublePrecision("manual_rate"),
});

export const projects = pgTable(
  "projects",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    color: text("color").notNull(),
    /** Presupuesto mensual en millonésimas de dólar. */
    budgetMicros: bigint("budget_micros", { mode: "number" }).notNull(),
    createdAt: when("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("projects_name_unique").on(sql`lower(${t.name})`)],
);

export const tasks = pgTable(
  "tasks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Orden de carga: varias tareas anotadas juntas comparten la fecha. */
    seq: integer("seq").generatedAlwaysAsIdentity(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    status: text("status", { enum: ["pending", "done"] }).notNull().default("pending"),
    /** Vacío: se usa el modelo sugerido. */
    model: text("model", { enum: ["eco", "mid", "pro"] }),
    dueOn: date("due_on"),
    createdAt: when("created_at").notNull().defaultNow(),
    /** Las tareas quitadas se conservan para poder deshacer. */
    deletedAt: when("deleted_at"),
  },
  (t) => [index("tasks_project_idx").on(t.projectId)],
);

export const RUN_STATUS = [
  "starting", "running", "pausing", // el agente puede estar gastando
  "paused", "capped", // detenido, con el tope reservado
  "review", "error", // terminó y espera una decisión
  "approved", "discarded",
] as const;
export type RunStatus = (typeof RUN_STATUS)[number];
export const WORKING = ["starting", "running", "pausing"] satisfies RunStatus[];
export const OPEN = [...WORKING, "paused", "capped"] satisfies RunStatus[];
export const CURRENT = [...OPEN, "review", "error"] satisfies RunStatus[];

/** Cada vez que un agente trabaja en una tarea. Se conserva aunque se borre la tarea: es el historial de gasto. */
export const runs = pgTable(
  "runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    taskId: uuid("task_id").references(() => tasks.id, { onDelete: "set null" }),
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "set null" }),
    model: text("model", { enum: ["eco", "mid", "pro"] }).notNull(),
    instructions: text("instructions").notNull().default(""),
    status: text("status", { enum: RUN_STATUS }).notNull().default("starting"),
    /** Anthropic cuenta y limita en centavos de dólar. */
    capCents: integer("cap_cents").notNull(),
    costCents: integer("cost_cents").notNull().default(0),
    tokens: bigint("tokens", { mode: "number" }).notNull().default(0),
    sessionId: text("session_id"),
    /** Última detención ya atendida: distingue una pausa vieja de una nueva después de seguir. */
    idleEventId: text("idle_event_id"),
    warnedAt: when("warned_at"),
    result: text("result"),
    error: text("error"),
    /** Último pedido al agente. Si no hay señales después de un rato, no llegó. */
    sentAt: when("sent_at").notNull().defaultNow(),
    startedAt: when("started_at").notNull().defaultNow(),
    endedAt: when("ended_at"),
    decidedAt: when("decided_at"),
  },
  (t) => [
    index("runs_started_idx").on(t.startedAt),
    uniqueIndex("runs_current_per_task")
      .on(t.taskId)
      .where(sql`${t.status} not in ('approved', 'discarded')`),
    // En esta etapa trabaja un agente a la vez.
    uniqueIndex("runs_one_working")
      .on(sql`(true)`)
      .where(sql`${t.status} in ('starting', 'running', 'pausing')`),
  ],
);

/** Lo que se crea una sola vez en la cuenta del proveedor. Se vacía al cambiar la clave. */
export const providerSetup = pgTable("provider_setup", {
  name: text("name").primaryKey(),
  externalId: text("external_id").notNull(),
});

/** Claves de proveedores. Solo se guarda el texto cifrado y los últimos 4 caracteres. */
export const secrets = pgTable("secrets", {
  provider: text("provider").primaryKey(),
  ciphertext: text("ciphertext").notNull(),
  last4: text("last4").notNull(),
  updatedAt: when("updated_at").notNull().defaultNow(),
});

export const sessions = pgTable("sessions", {
  /** SHA-256 del valor de la cookie: quien lea la base no puede usar la sesión. */
  tokenHash: text("token_hash").primaryKey(),
  login: text("login").notNull(),
  local: boolean("local").notNull().default(false),
  expiresAt: when("expires_at").notNull(),
});
