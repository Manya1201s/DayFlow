import { z } from "zod";
import { config } from "../../config";
import type { Db } from "../../db";
import { rateLimit } from "../../ratelimit.ts";
import { date } from "../../schemas.ts";
import * as ai from "../../services/ai.ts";
import { AppError } from "../../services/common.ts";
import { route } from "../router";

const settings = () => ({ apiKey: config.openaiKey, model: config.openaiModel });

/** Cost control: a per-user daily budget, checked only when a real call can happen. */
async function budget(db: Db, userId: string) {
  if (!config.openaiKey) throw new AppError(503, ai.NOT_CONFIGURED);
  await rateLimit(db, `ai:${userId}`, config.aiDailyLimit, 86_400);
}

route("GET", "ai/conversations", {}, ({ run }) => run(async (ctx) => ({ conversations: await ai.conversations(ctx), configured: Boolean(config.openaiKey) })));
route("GET", "ai/conversations/:id", {}, ({ run, params }) => run((ctx) => ai.conversation(ctx, params.id)));
route("DELETE", "ai/conversations/:id", {}, ({ run, params }) => run((ctx) => ai.deleteConversation(ctx, params.id)));

route("POST", "ai/chat", { body: z.object({ conversationId: z.uuid().nullable().default(null), message: z.string().trim().min(1).max(2000) }) },
  async ({ db, user, run, body }) => {
    await budget(db, user.id);
    return ai.chat(settings(), run, body.conversationId, body.message);
  });

const decision = z.discriminatedUnion("approve", [
  z.object({ approve: z.literal(true), fingerprint: z.string().length(64) }),
  z.object({ approve: z.literal(false) }),
]);
route("POST", "ai/actions/:id", { body: decision }, ({ run, params, body }) =>
  run((ctx) => ai.decide(ctx, params.id, body.approve, body.approve ? body.fingerprint : undefined)));

route("GET", "ai/coach", { query: z.object({ kind: z.enum(["daily", "weekly"]).default("daily") }) },
  ({ run, query }) => run(async (ctx) => ({ facts: await ai.coachFacts(ctx, query.kind), configured: Boolean(config.openaiKey) })));

route("POST", "ai/coach", { body: z.object({ kind: z.enum(["daily", "weekly"]) }) }, async ({ db, user, run, body }) => {
  await budget(db, user.id);
  return ai.coachReview(settings(), run, body.kind);
});

route("POST", "ai/explain", { body: z.object({ day: date }) }, async ({ db, user, run, body }) => {
  await budget(db, user.id);
  return ai.explainSchedule(settings(), run, body.day);
});
