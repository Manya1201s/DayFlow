// Applies supabase/migrations to the database in DATABASE_URL.
import { createPostgresDb, migrate } from "../src/lib/db/core.ts";
import { existsSync } from "node:fs";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const url = process.env.DATABASE_URL;
if (!url) {
  console.error("Set DATABASE_URL (in .env.local or the environment). Local mode migrates itself.");
  process.exit(1);
}
const db = await createPostgresDb(url, { max: 1 });
try {
  const applied = await migrate(db, process.cwd(), false);
  console.log(applied.length ? `Applied: ${applied.join(", ")}` : "Database is up to date.");
} finally {
  await db.close();
}
