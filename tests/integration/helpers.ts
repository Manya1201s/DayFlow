import { createEmbeddedDb, migrate, type Db } from "../../src/lib/db/core.ts";
import { ensureProfile, type Ctx } from "../../src/lib/services/common.ts";

export async function testDb(): Promise<Db> {
  const db = await createEmbeddedDb();
  await migrate(db, process.cwd(), true);
  return db;
}

export async function createUser(db: Db, email: string, now = new Date()) {
  const [{ id }] = await db.asSystem((q) => q<{ id: string }>("insert into auth.users (email) values ($1) returning id", [email]));
  const as = <T>(fn: (ctx: Ctx) => Promise<T>, at = now) => db.asUser(id, (q) => fn({ q, userId: id, now: at }));
  await as((ctx) => ensureProfile(ctx, email.split("@")[0]));
  return { id, as };
}
