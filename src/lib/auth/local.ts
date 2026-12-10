// Local-mode accounts. Used only when Supabase is not configured.
import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import type { Db } from "../db/core.ts";
import { AppError } from "../services/common.ts";

const scrypt = promisify(scryptCallback) as (password: string, salt: Buffer, length: number) => Promise<Buffer>;
export const SESSION_DAYS = 30;
const sha = (value: string) => createHash("sha256").update(value).digest("hex");

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString("hex")}$${(await scrypt(password, salt, 64)).toString("hex")}`;
}

export async function verifyPassword(password: string, stored: string) {
  const [, salt, hash] = stored.split("$");
  const expected = Buffer.from(hash, "hex");
  return timingSafeEqual(await scrypt(password, Buffer.from(salt, "hex"), expected.length), expected);
}

/** Local mode has no mail server: messages are written to the data folder. */
function deliver(dataDir: string, to: string, subject: string, link: string) {
  const dir = join(dataDir, "outbox");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${Date.now()}-${randomBytes(3).toString("hex")}.txt`), `To: ${to}\nSubject: ${subject}\n\n${link}\n`);
  console.log(`[dayflow] "${subject}" written to ${dir}`);
}

async function issueToken(db: Db, userId: string, purpose: "verify" | "reset") {
  const token = randomBytes(32).toString("base64url");
  await db.asSystem((q) => q(
    "insert into local_auth.tokens (token_hash, user_id, purpose, expires_at) values ($1,$2,$3, now() + interval '1 hour')",
    [sha(token), userId, purpose]));
  return token;
}

async function consumeToken(db: Db, token: string, purpose: "verify" | "reset") {
  const [row] = await db.asSystem((q) => q<{ user_id: string }>(
    "update local_auth.tokens set used_at = now() where token_hash = $1 and purpose = $2 and used_at is null and expires_at > now() returning user_id",
    [sha(token), purpose]));
  if (!row) throw new AppError(400, "This link is invalid or has expired. Request a new one.");
  return row.user_id;
}

export interface Options { dataDir: string; appUrl: string; requireVerification: boolean }

export async function register(db: Db, o: Options, email: string, password: string) {
  const hash = await hashPassword(password);
  const userId = await db.asSystem(async (q) => {
    const existing = await q("select 1 from auth.users where lower(email) = $1", [email]);
    if (existing.length) throw new AppError(409, "An account with this email already exists. Try signing in.");
    const [{ id }] = await q<{ id: string }>("insert into auth.users (email) values ($1) returning id", [email]);
    await q("insert into local_auth.credentials (user_id, password_hash, verified_at) values ($1, $2, case when $3::boolean then null else now() end)",
      [id, hash, o.requireVerification]);
    return id;
  });
  if (o.requireVerification) await sendVerification(db, o, userId, email);
  return { userId, needsVerification: o.requireVerification };
}

async function sendVerification(db: Db, o: Options, userId: string, email: string) {
  const token = await issueToken(db, userId, "verify");
  deliver(o.dataDir, email, "Verify your DayFlow email", `${o.appUrl}/api/auth/callback?verify=${token}`);
}

export async function verifyEmail(db: Db, token: string) {
  const userId = await consumeToken(db, token, "verify");
  await db.asSystem((q) => q("update local_auth.credentials set verified_at = now() where user_id = $1", [userId]));
  return userId;
}

const DUMMY = `scrypt$${"0".repeat(32)}$${"0".repeat(128)}`;

export async function checkCredentials(db: Db, o: Options, email: string, password: string) {
  const [row] = await db.asSystem((q) => q<{ id: string; password_hash: string; verified_at: string | null }>(
    "select u.id, c.password_hash, c.verified_at from auth.users u join local_auth.credentials c on c.user_id = u.id where lower(u.email) = $1", [email]));
  // Hash even for unknown emails so response time does not reveal accounts.
  const ok = await verifyPassword(password, row?.password_hash ?? DUMMY);
  if (!row || !ok) throw new AppError(401, "Incorrect email or password");
  if (o.requireVerification && !row.verified_at) {
    await sendVerification(db, o, row.id, email);
    throw new AppError(403, "Verify your email first. A new link has been sent.");
  }
  return row.id;
}

export async function createSession(db: Db, userId: string, userAgent: string) {
  const token = randomBytes(32).toString("base64url");
  await db.asSystem((q) => q(
    "insert into local_auth.sessions (token_hash, user_id, user_agent, expires_at) values ($1,$2,$3, now() + make_interval(days => $4::int))",
    [sha(token), userId, userAgent.slice(0, 300), SESSION_DAYS]));
  return token;
}

export async function sessionUser(db: Db, token: string) {
  const [row] = await db.asSystem((q) => q<{ id: string; email: string; session_id: string }>(
    `update local_auth.sessions s set last_seen_at = now() from auth.users u
     where s.token_hash = $1 and s.expires_at > now() and u.id = s.user_id
     returning u.id, u.email, s.id as session_id`, [sha(token)]));
  return row ? { id: row.id, email: row.email, sessionId: row.session_id } : null;
}

export const endSession = (db: Db, token: string) =>
  db.asSystem((q) => q("delete from local_auth.sessions where token_hash = $1", [sha(token)]));

export const listSessions = (db: Db, userId: string) =>
  db.asSystem((q) => q<{ id: string; user_agent: string; created_at: string; last_seen_at: string }>(
    "select id, user_agent, created_at, last_seen_at from local_auth.sessions where user_id = $1 and expires_at > now() order by last_seen_at desc", [userId]));

export const revokeSession = (db: Db, userId: string, sessionId: string) =>
  db.asSystem((q) => q("delete from local_auth.sessions where id = $1 and user_id = $2", [sessionId, userId]));

export async function requestReset(db: Db, o: Options, email: string) {
  const [row] = await db.asSystem((q) => q<{ id: string }>("select id from auth.users where lower(email) = $1", [email]));
  if (!row) return; // same response either way
  const token = await issueToken(db, row.id, "reset");
  deliver(o.dataDir, email, "Reset your DayFlow password", `${o.appUrl}/reset-password?token=${token}`);
}

async function setPassword(db: Db, userId: string, password: string, keepSessionId: string | null) {
  const hash = await hashPassword(password);
  await db.asSystem(async (q) => {
    await q("update local_auth.credentials set password_hash = $2, verified_at = coalesce(verified_at, now()) where user_id = $1", [userId, hash]);
    await q("delete from local_auth.sessions where user_id = $1 and ($2::uuid is null or id <> $2::uuid)", [userId, keepSessionId]);
  });
}

export async function resetPassword(db: Db, token: string, password: string) {
  await setPassword(db, await consumeToken(db, token, "reset"), password, null);
}

export async function assertPassword(db: Db, userId: string, password: string) {
  const [row] = await db.asSystem((q) => q<{ password_hash: string }>("select password_hash from local_auth.credentials where user_id = $1", [userId]));
  if (!row || !(await verifyPassword(password, row.password_hash))) throw new AppError(403, "Your current password is incorrect");
}

export async function changePassword(db: Db, userId: string, sessionId: string, current: string, next: string) {
  await assertPassword(db, userId, current);
  await setPassword(db, userId, next, sessionId);
}
