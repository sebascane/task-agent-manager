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
    status: text("status", { enum: ["pending"] }).notNull().default("pending"),
    /** Vacío: se usa el modelo sugerido. */
    model: text("model", { enum: ["eco", "mid", "pro"] }),
    dueOn: date("due_on"),
    createdAt: when("created_at").notNull().defaultNow(),
    /** Las tareas quitadas se conservan para poder deshacer. */
    deletedAt: when("deleted_at"),
  },
  (t) => [index("tasks_project_idx").on(t.projectId)],
);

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
