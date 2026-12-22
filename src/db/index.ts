import "server-only";
import { mkdirSync } from "node:fs";
import path from "node:path";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

const migrationsFolder = path.join(process.cwd(), "drizzle");

async function connect(): Promise<Db> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const [{ Pool }, { drizzle }, { migrate }] = await Promise.all([
      import("pg"),
      import("drizzle-orm/node-postgres"),
      import("drizzle-orm/node-postgres/migrator"),
    ]);
    const db = drizzle(new Pool({ connectionString: url }), { schema });
    await migrate(db, { migrationsFolder });
    return db;
  }

  // Sin DATABASE_URL usamos PGlite: PostgreSQL dentro del mismo proceso, guardado en una carpeta.
  const [{ PGlite }, { drizzle }, { migrate }] = await Promise.all([
    import("@electric-sql/pglite"),
    import("drizzle-orm/pglite"),
    import("drizzle-orm/pglite/migrator"),
  ]);
  const dir = path.resolve(/* turbopackIgnore: true */ process.env.DATA_DIR || ".data/db");
  mkdirSync(dir, { recursive: true });
  const db = drizzle(new PGlite(dir), { schema });
  await migrate(db, { migrationsFolder });
  return db;
}

// En desarrollo los módulos se recargan; la conexión tiene que ser siempre la misma.
const store = globalThis as typeof globalThis & { __db?: Promise<Db> };

export function getDb(): Promise<Db> {
  store.__db ??= connect().catch((error) => {
    store.__db = undefined;
    throw error;
  });
  return store.__db;
}
