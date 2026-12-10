import type { Message } from "./background.ts";
import { normalizeDomain, type State } from "./state.ts";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const say = (text: string) => ($("message").textContent = text);

async function send(message: Message) {
  const result = await chrome.runtime.sendMessage(message);
  if (!result?.ok) return say(result?.error ?? "The extension is not responding");
  render(result.state as State);
}

function render(s: State) {
  $<HTMLInputElement>("app-url").value = s.appUrl;
  $("connection").textContent = s.token ? (s.lastError || "Connected") : "Not connected";
  const list = $("list");
  list.replaceChildren();
  for (const domain of [...new Set([...s.remoteSites, ...s.localSites])].sort()) {
    const row = document.createElement("li");
    const name = document.createElement("span");
    name.textContent = domain;
    row.append(name);
    if (s.localSites.includes(domain)) {
      const remove = document.createElement("button");
      remove.textContent = "Remove";
      remove.addEventListener("click", () => void send({ type: "removeSite", domain }));
      row.append(remove);
    } else {
      const note = document.createElement("small");
      note.textContent = "from DayFlow";
      row.append(note);
    }
    list.append(row);
  }
}

$("connect").addEventListener("submit", async (e) => {
  e.preventDefault();
  say("");
  let url: URL;
  try {
    url = new URL($<HTMLInputElement>("app-url").value);
  } catch {
    return say("Enter a full address, such as http://localhost:3000");
  }
  // A deployed DayFlow needs permission for its own origin (asked once).
  const granted = await chrome.permissions.request({ origins: [`${url.protocol}//${url.hostname}/*`] });
  if (!granted) return say("Permission to reach DayFlow was not granted");
  await send({ type: "connect", appUrl: url.origin, token: $<HTMLInputElement>("token").value });
  $<HTMLInputElement>("token").value = "";
});

$("disconnect").addEventListener("click", () => void send({ type: "disconnect" }));

$("add").addEventListener("submit", async (e) => {
  e.preventDefault();
  say("");
  const domain = normalizeDomain($<HTMLInputElement>("domain").value);
  if (!domain) return say("Enter a website such as example.com");
  // Optional: lets us show the DayFlow block page instead of a browser error.
  await chrome.permissions.request({ origins: [`*://*.${domain}/*`] }).catch(() => false);
  await send({ type: "addSite", domain });
  $<HTMLInputElement>("domain").value = "";
});

$("friendly").addEventListener("click", async () => {
  const { state } = await chrome.runtime.sendMessage({ type: "get" } satisfies Message);
  const origins = [...new Set<string>([...state.remoteSites, ...state.localSites])].map((d) => `*://*.${d}/*`);
  if (!origins.length) return say("Add a website first");
  const granted = await chrome.permissions.request({ origins });
  say(granted ? "The DayFlow block page is enabled for your list" : "Permission was not granted");
  await send({ type: "refreshRules" });
});

void send({ type: "sync" });
