// One entry point for the REST API: routing, authentication, CSRF protection,
// validation and error handling are enforced here for every endpoint.
import "server-only";
import { z } from "zod";
import { getUser, type User } from "../auth";
import { config } from "../config";
import { getDb, type Db } from "../db";
import { rateLimit } from "../ratelimit.ts";
import { hashToken } from "../services/account.ts";
import { AppError, type Ctx } from "../services/common.ts";

export type Run = <T>(fn: (ctx: Ctx) => Promise<T>) => Promise<T>;

interface Args<B, Q> {
  req: Request;
  db: Db;
  params: Record<string, string>;
  body: B;
  query: Q;
  ip: string;
  /** Present on authenticated routes. */
  user: User;
  /** Runs work in a transaction limited to the user's own rows. */
  run: Run;
}

interface Options<B extends z.ZodType, Q extends z.ZodType> {
  /** "user" = signed-in session (default), "extension" = bearer token, "public" = none. */
  auth?: "user" | "public" | "extension";
  body?: B;
  query?: Q;
}

interface Route {
  method: string;
  pattern: string[];
  options: Options<z.ZodType, z.ZodType>;
  handler: (args: Args<unknown, unknown>) => Promise<unknown>;
}

const routes: Route[] = [];

export function route<B extends z.ZodType, Q extends z.ZodType>(
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  path: string,
  options: Options<B, Q>,
  handler: (args: Args<z.infer<B>, z.infer<Q>>) => Promise<unknown>,
) {
  routes.push({ method, pattern: path.split("/").filter(Boolean), options, handler: handler as Route["handler"] });
}

function match(method: string, segments: string[]) {
  let pathExists = false;
  for (const r of routes) {
    if (r.pattern.length !== segments.length) continue;
    const params: Record<string, string> = {};
    const ok = r.pattern.every((part, i) => {
      if (!part.startsWith(":")) return part === segments[i];
      params[part.slice(1)] = segments[i];
      return true;
    });
    if (!ok) continue;
    pathExists = true;
    if (r.method === method) return { route: r, params };
  }
  throw new AppError(pathExists ? 405 : 404, pathExists ? "Method not allowed" : "Not found");
}

/** Cookie-authenticated writes must come from our own pages. */
function assertSameOrigin(req: Request) {
  const origin = req.headers.get("origin");
  const site = req.headers.get("sec-fetch-site");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  let sameHost = false;
  try { sameHost = !!origin && new URL(origin).host === host; } catch {}
  if (site === "same-origin" || (sameHost && (!site || site === "same-site"))) return;
  throw new AppError(403, "Cross-site request blocked");
}

async function readBody(req: Request) {
  if (!req.headers.get("content-type")?.includes("application/json")) throw new AppError(415, "Send JSON");
  const text = await req.text();
  if (text.length > 400_000) throw new AppError(413, "Request is too large");
  try { return JSON.parse(text) as unknown; } catch { throw new AppError(400, "Invalid JSON"); }
}

async function extensionUser(db: Db, req: Request): Promise<User> {
  const token = req.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
  if (!token.startsWith("dfx_")) throw new AppError(401, "Connect the extension with a token from DayFlow settings");
  const [row] = await db.asSystem((q) => q<{ user_id: string }>(
    "update extension_tokens set last_used_at = now() where token_hash = $1 returning user_id", [hashToken(token)]));
  if (!row) throw new AppError(401, "This extension token is no longer valid");
  return { id: row.user_id, email: "", sessionId: null };
}

const json = (data: unknown, status = 200) =>
  Response.json(data ?? { ok: true }, { status, headers: { "Cache-Control": "no-store" } });

export async function dispatch(req: Request, segments: string[]): Promise<Response> {
  try {
    const { route: r, params } = match(req.method, segments);
    for (const [key, value] of Object.entries(params)) {
      if (key.toLowerCase().endsWith("id") && !z.uuid().safeParse(value).success) throw new AppError(404, "Not found");
    }
    const auth = r.options.auth ?? "user";
    const writes = req.method !== "GET";
    if (writes && auth !== "extension") assertSameOrigin(req);

    const db = await getDb();
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
    let user: User | null = null;
    if (auth === "user") {
      user = await getUser();
      if (!user) throw new AppError(401, "Please sign in");
      if (writes) await rateLimit(db, `write:${user.id}`, 300, 60);
    } else if (auth === "extension") {
      await rateLimit(db, `ext:${ip}`, 120, 60);
      user = await extensionUser(db, req);
    }

    const query = r.options.query?.parse(Object.fromEntries(new URL(req.url).searchParams)) ?? {};
    const body = r.options.body ? r.options.body.parse(await readBody(req)) : {};
    const run: Run = (fn) => db.asUser(user!.id, (q) => fn({ q, userId: user!.id, now: new Date() }));

    const result = await r.handler({ req, db, params, body, query, ip, user: user!, run });
    return result instanceof Response ? result : json(result);
  } catch (error) {
    return errorResponse(error);
  }
}

function errorResponse(error: unknown): Response {
  if (error instanceof AppError) return json({ error: error.message }, error.status);
  if (error instanceof z.ZodError) {
    const issue = error.issues[0];
    return json({ error: `${issue.path.join(".") || "input"}: ${issue.message}`, field: issue.path.join(".") }, 400);
  }
  const code = (error as { code?: string }).code;
  if (code === "23505") return json({ error: "That already exists" }, 409);
  if (code === "23503" || code === "23514" || code === "22P02" || code === "22007" || code === "22008") {
    return json({ error: "That request refers to invalid data" }, 400);
  }
  // Log the failure without request bodies, tokens or other user data.
  console.error("[api] unhandled error:", error instanceof Error ? `${error.name}: ${error.message}` : "unknown");
  const configuration = error instanceof Error && error.message.includes("not configured");
  return json({ error: configuration && config.mode === "local" ? (error as Error).message : "Something went wrong" }, 500);
}
