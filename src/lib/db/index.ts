import "server-only";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { config } from "../config";
import { createEmbeddedDb, createPostgresDb, migrate, type Db, type Query } from "./core.ts";

export type { Db, Query };

const store = globalThis as unknown as { dayflowDb?: Promise<Db> };

async function open(): Promise<Db> {
  if (config.databaseUrl) return createPostgresDb(config.databaseUrl);
  if (config.mode !== "local") {
    throw new Error("DATABASE_URL is required when Supabase authentication is configured.");
  }
  const dir = join(config.dataDir, "db");
  mkdirSync(dir, { recursive: true });
  const db = await createEmbeddedDb(dir);
  await migrate(db, process.cwd(), true);
  return db;
}

export function getDb(): Promise<Db> {
  store.dayflowDb ??= open().catch((error) => {
    store.dayflowDb = undefined;
    throw error;
  });
  return store.dayflowDb;
}
