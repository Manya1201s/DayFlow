import { blockedDomains, buildRules, DEFAULTS, focusActive, nextChange, normalizeDomain, type State } from "./state.ts";

export type Message =
  | { type: "get" }
  | { type: "sync" }
  | { type: "start"; minutes: number }
  | { type: "end" }
  | { type: "allow"; domain: string }
  | { type: "addSite"; domain: string }
  | { type: "removeSite"; domain: string }
  | { type: "connect"; appUrl: string; token: string }
  | { type: "disconnect" }
  | { type: "refreshRules" };

const read = async (): Promise<State> => ({ ...DEFAULTS, ...(await chrome.storage.local.get(DEFAULTS as unknown as Record<string, unknown>)) }) as State;
const write = (patch: Partial<State>) => chrome.storage.local.set(patch);

async function api(s: State, path: string, body?: unknown) {
  const response = await fetch(`${s.appUrl}/api/${path}`, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${s.token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error ?? `DayFlow returned ${response.status}`);
  return data;
}

let applying: Promise<void> = Promise.resolve();

/** Rebuilds blocking rules from stored state. Serialised so updates cannot interleave. */
function apply(): Promise<void> {
  applying = applying.then(async () => {
    const s = await read();
    const now = Date.now();
    const domains = blockedDomains(s, now);
    const canRedirect = new Set<string>();
    for (const d of domains) {
      if (await chrome.permissions.contains({ origins: [`*://*.${d}/*`] })) canRedirect.add(d);
    }
    const existing = await chrome.declarativeNetRequest.getDynamicRules();
    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds: existing.map((r) => r.id),
      addRules: buildRules(domains, canRedirect) as chrome.declarativeNetRequest.Rule[],
    });
    await chrome.action.setBadgeText({ text: focusActive(s, now) ? "ON" : "" });
    await chrome.action.setBadgeBackgroundColor({ color: "#0b7a6f" });
    const next = nextChange(s, now);
    if (next) await chrome.alarms.create("expiry", { when: next + 500 });
  }).catch((error) => console.error("[dayflow] could not update rules", error));
  return applying;
}

async function sync() {
  const s = await read();
  if (s.token) {
    try {
      const data = await api(s, "extension/state");
      const offset = Date.now() - Date.parse(data.serverNow);
      const x = data.session;
      // Temporary unblocks belong to one session; a new session starts fully blocked.
      const fresh = x && x.id !== s.session?.id;
      await write({
        ...(fresh ? { allow: {} } : {}),
        remoteSites: data.sites,
        lastError: "",
        session: x && {
          id: x.id, kind: x.kind, status: x.status, task: x.task_title,
          endsAt: Date.parse(x.started_at) + (x.paused_seconds + x.planned_seconds) * 1000 + offset,
        },
      });
    } catch (error) {
      // Keep the cached session: it still expires on time while the app is unreachable.
      await write({ lastError: (error as Error).message });
    }
  }
  await apply();
}

async function handle(message: Message) {
  const s = await read();
  if (message.type === "connect") {
    const appUrl = new URL(message.appUrl).origin;
    await write({ appUrl, token: message.token.trim(), lastError: "", dismissedSession: "" });
    await sync();
  } else if (message.type === "disconnect") {
    await write({ token: "", session: null, remoteSites: [], lastError: "" });
  } else if (message.type === "start") {
    const minutes = Math.min(240, Math.max(1, Math.round(message.minutes)));
    await write({ dismissedSession: "", allow: {} });
    if (s.token) {
      try {
        await api(s, "extension/focus", { minutes, kind: "focus", taskId: null, requestId: crypto.randomUUID() });
      } catch (error) {
        await write({ localFocusUntil: Date.now() + minutes * 60_000, lastError: (error as Error).message });
      }
    } else {
      await write({ localFocusUntil: Date.now() + minutes * 60_000 });
    }
    await sync();
  } else if (message.type === "end") {
    // Emergency exit: unblock first, then tell the server if it can be reached.
    await write({ localFocusUntil: 0, dismissedSession: s.session?.id ?? "" });
    await apply();
    if (s.token && s.session) await api(s, `extension/focus/${s.session.id}`, { action: "cancel" }).catch(() => {});
    await sync();
  } else if (message.type === "allow") {
    await write({ allow: { ...s.allow, [message.domain]: Date.now() + 5 * 60_000 } });
  } else if (message.type === "addSite") {
    const domain = normalizeDomain(message.domain);
    if (!domain) throw new Error("Enter a website such as example.com");
    if (!s.localSites.includes(domain)) await write({ localSites: [...s.localSites, domain] });
  } else if (message.type === "removeSite") {
    await write({ localSites: s.localSites.filter((d) => d !== message.domain) });
  } else if (message.type === "sync") {
    await sync();
  }
  if (message.type !== "get") await apply();
  return read();
}

chrome.runtime.onMessage.addListener((message: Message, sender, respond) => {
  // Only the extension's own pages may send commands.
  if (sender.id !== chrome.runtime.id) return false;
  handle(message).then(
    (state) => respond({ ok: true, state: { ...state, token: state.token ? "connected" : "" } }),
    (error: Error) => respond({ ok: false, error: error.message }),
  );
  return true;
});

function schedule() {
  void chrome.alarms.create("sync", { periodInMinutes: 0.5 });
  void sync();
}
chrome.runtime.onInstalled.addListener(schedule);
chrome.runtime.onStartup.addListener(schedule);
chrome.alarms.onAlarm.addListener((alarm) => void (alarm.name === "sync" ? sync() : apply()));
