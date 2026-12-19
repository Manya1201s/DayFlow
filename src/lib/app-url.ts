type Env = Record<string, string | undefined>;

/**
 * The public address used in email links and OAuth redirects. APP_URL wins; on Vercel without it, the project's
 * production domain (a system variable Vercel provides) is used instead of localhost, which would break those links.
 */
export function resolveAppUrl(env: Env) {
  const vercel = env.VERCEL && env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${env.VERCEL_PROJECT_PRODUCTION_URL}` : "";
  return (env.APP_URL || vercel || "http://localhost:3000").replace(/\/$/, "");
}

/** Session cookies are https-only whenever the app is served over https (always the case on Vercel). */
export const secureCookiesFor = (env: Env) => resolveAppUrl(env).startsWith("https://") || Boolean(env.VERCEL);
