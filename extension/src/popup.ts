import type { Message } from "./background.ts";
import { focusActive, type State } from "./state.ts";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

async function send(message: Message) {
  const result = await chrome.runtime.sendMessage(message);
  if (!result?.ok) {
    $("error").textContent = result?.error ?? "The extension is not responding";
    return;
  }
  render(result.state as State);
}

let state: State | null = null;

function render(next: State) {
  state = next;
  const now = Date.now();
  const active = focusActive(next, now);
  const endsAt = next.localFocusUntil > now ? next.localFocusUntil : next.session?.endsAt ?? 0;
  const seconds = Math.max(0, Math.round((endsAt - now) / 1000));
  $("status").textContent = active
    ? `Focusing — ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")} left`
    : next.session?.status === "paused" ? "Session paused — sites are open" : "Not focusing";
  $("start-form").hidden = active;
  $("end").hidden = !active;
  $("sites").textContent = `${new Set([...next.remoteSites, ...next.localSites]).size} sites on your block list`;
  $("link").textContent = next.token ? "Connected to DayFlow" : "Not connected (local block list only)";
  $("error").textContent = next.lastError ? `Sync problem: ${next.lastError}` : "";
}

$("start-form").addEventListener("submit", (e) => {
  e.preventDefault();
  void send({ type: "start", minutes: Number($<HTMLInputElement>("minutes").value) });
});
$("end").addEventListener("click", () => void send({ type: "end" }));
$("options").addEventListener("click", () => void chrome.runtime.openOptionsPage());

void send({ type: "sync" });
setInterval(() => state && render(state), 1000);
