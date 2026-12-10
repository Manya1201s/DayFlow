// Pure blocking logic, kept free of browser APIs so it can be unit-tested.

export interface State {
  appUrl: string;
  token: string;
  remoteSites: string[];
  localSites: string[];
  session: { id: string; kind: "focus" | "break"; status: "running" | "paused"; endsAt: number; task: string | null } | null;
  localFocusUntil: number;
  /** Server session the user left through the emergency exit. */
  dismissedSession: string;
  allow: Record<string, number>;
  lastError: string;
}

export const DEFAULTS: State = {
  appUrl: "http://localhost:3000", token: "", remoteSites: [], localSites: [], session: null,
  localFocusUntil: 0, dismissedSession: "", allow: {}, lastError: "",
};

export function focusActive(s: State, now: number): boolean {
  if (s.localFocusUntil > now) return true;
  const session = s.session;
  return !!session && session.kind === "focus" && session.status === "running" && session.endsAt > now && session.id !== s.dismissedSession;
}

export function blockedDomains(s: State, now: number): string[] {
  if (!focusActive(s, now)) return [];
  return [...new Set([...s.remoteSites, ...s.localSites])].filter((d) => !(s.allow[d] > now)).sort();
}

/** The next moment at which the rules must be recalculated, or null. */
export function nextChange(s: State, now: number): number | null {
  const times = [s.localFocusUntil, s.session?.status === "running" ? s.session.endsAt : 0, ...Object.values(s.allow)].filter((t) => t > now);
  return times.length ? Math.min(...times) : null;
}

export function buildRules(domains: string[], canRedirect: Set<string>) {
  return domains.map((domain, index) => ({
    id: index + 1,
    priority: 1,
    // "||domain^" matches the domain and its subdomains only.
    condition: { urlFilter: `||${domain}^`, resourceTypes: ["main_frame" as const] },
    // Redirecting needs access to the site; without it the page is simply blocked.
    action: canRedirect.has(domain)
      ? { type: "redirect" as const, redirect: { extensionPath: `/blocked.html?site=${domain}` } }
      : { type: "block" as const },
  }));
}

export function normalizeDomain(input: string): string | null {
  const value = input.trim().toLowerCase();
  try {
    const host = new URL(value.includes("://") ? value : `http://${value}`).hostname.replace(/^www\./, "").replace(/\.$/, "");
    return /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/.test(host) ? host : null;
  } catch {
    return null;
  }
}
