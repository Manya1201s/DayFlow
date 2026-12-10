// Database access. Every user request runs inside a transaction as the
// `authenticated` role with that user's id, so Row Level Security applies on
// both the embedded database and Supabase.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

export type Query = <R = Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<R[]>;

export interface Db {
  kind: "embedded" | "postgres";
  /** Runs `fn` in a transaction restricted to the user's own rows. */
  asUser<T>(userId: string, fn: (q: Query) => Promise<T>): Promise<T>;
  /** Privileged transaction. Only for authentication, migrations and cron. */
  asSystem<T>(fn: (q: Query, exec: (sql: string) => Promise<void>) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

type Transaction = Db["asSystem"];

function wrap(kind: Db["kind"], transaction: Transaction, close: () => Promise<void>): Db {
  return {
    kind,
    close,
    asSystem: transaction,
    asUser(userId, fn) {
      return transaction(async (q, exec) => {
        await q("select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)", [
          userId, JSON.stringify({ sub: userId, role: "authenticated" }),
        ]);
        await exec("set local role authenticated");
        return fn(q);
      });
    },
  };
}

// Dates stay 'YYYY-MM-DD' strings and timestamps become ISO strings.
const DATE_OID = 1082;
const TIMESTAMPTZ_OID = 1184;
const INT8_OID = 20;
const toIso = (v: string) => new Date(v).toISOString();

export async function createEmbeddedDb(dataDir?: string): Promise<Db> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = await PGlite.create(dataDir, {
    parsers: { [DATE_OID]: (v: string) => v, [TIMESTAMPTZ_OID]: toIso, [INT8_OID]: Number },
  });
  const transaction: Transaction = (fn) =>
    pg.transaction(async (tx) =>
      fn(
        async <R>(sql: string, params?: unknown[]) => (await tx.query<R>(sql, params as never[])).rows,
        async (sql) => void (await tx.exec(sql)),
      )) as never;
  return wrap("embedded", transaction, () => pg.close());
}

export async function createPostgresDb(url: string, options: { max?: number } = {}): Promise<Db> {
  const { default: postgres } = await import("postgres");
  const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
  const sql = postgres(url, {
    max: options.max ?? 5,
    prepare: false, // required by Supabase's transaction pooler
    ssl: local ? false : "require",
    onnotice: () => {},
    types: {
      date: { to: DATE_OID, from: [DATE_OID], serialize: (v: string) => v, parse: (v: string) => v },
      timestamptz: { to: TIMESTAMPTZ_OID, from: [TIMESTAMPTZ_OID], serialize: (v: string | Date) => new Date(v).toISOString(), parse: toIso },
      int8: { to: INT8_OID, from: [INT8_OID], serialize: String, parse: Number },
    },
  });
  const transaction: Transaction = (fn) =>
    sql.begin((tx) =>
      fn(
        async <R>(text: string, params: unknown[] = []) => [...(await tx.unsafe(text, params as never[]))] as R[],
        async (text) => void (await tx.unsafe(text)),
      )) as never;
  return wrap("postgres", transaction, () => sql.end());
}

/** Applies pending SQL migrations. `localShim` adds the Supabase-compatible auth schema. */
export async function migrate(db: Db, root: string, localShim: boolean): Promise<string[]> {
  const applied: string[] = [];
  await db.asSystem(async (_q, exec) => {
    if (localShim) await exec(readFileSync(join(root, "db/local/shim.sql"), "utf8"));
    await exec("create schema if not exists dayflow_meta; create table if not exists dayflow_meta.migrations (name text primary key, applied_at timestamptz not null default now())");
  });
  const dir = join(root, "supabase/migrations");
  for (const name of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    await db.asSystem(async (q, exec) => {
      const done = await q("select 1 from dayflow_meta.migrations where name = $1", [name]);
      if (done.length) return;
      await exec(readFileSync(join(dir, name), "utf8"));
      await q("insert into dayflow_meta.migrations (name) values ($1)", [name]);
      applied.push(name);
    });
  }
  return applied;
}
