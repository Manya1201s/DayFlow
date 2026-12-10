import type { Message } from "./background.ts";
import { normalizeDomain } from "./state.ts";

const site = normalizeDomain(new URLSearchParams(location.search).get("site") ?? "");
const $ = (id: string) => document.getElementById(id)!;
$("site").textContent = site ?? "This site";

async function send(message: Message) {
  const result = await chrome.runtime.sendMessage(message);
  return Boolean(result?.ok);
}

$("allow").addEventListener("click", async () => {
  if (site && (await send({ type: "allow", domain: site }))) location.replace(`https://${site}`);
});
$("end").addEventListener("click", async () => {
  if ((await send({ type: "end" })) && site) location.replace(`https://${site}`);
});
