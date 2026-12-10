import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { blockedDomains, buildRules, DEFAULTS, focusActive, nextChange, normalizeDomain, type State } from "../../extension/src/state.ts";

const now = 1_000_000;
const session = { id: "s1", kind: "focus" as const, status: "running" as const, endsAt: now + 60_000, task: null };
const state = (over: Partial<State> = {}): State => ({ ...DEFAULTS, remoteSites: ["a.com"], localSites: ["b.com", "a.com"], ...over });

describe("extension blocking logic", () => {
  it("blocks only during a running focus session", () => {
    assert.deepEqual(blockedDomains(state(), now), []);
    assert.deepEqual(blockedDomains(state({ session }), now), ["a.com", "b.com"]);
    assert.equal(focusActive(state({ session: { ...session, status: "paused" } }), now), false);
    assert.equal(focusActive(state({ session: { ...session, kind: "break" } }), now), false);
  });
  it("stops blocking when the session expires, even offline", () => {
    assert.equal(focusActive(state({ session }), now + 61_000), false);
  });
  it("honours temporary unblocks and the emergency exit", () => {
    assert.deepEqual(blockedDomains(state({ session, allow: { "a.com": now + 1000 } }), now), ["b.com"]);
    assert.equal(focusActive(state({ session, dismissedSession: "s1" }), now), false);
    assert.equal(nextChange(state({ session, allow: { "a.com": now + 1000 } }), now), now + 1000);
  });
  it("builds main-frame rules and redirects only with site access", () => {
    const rules = buildRules(["a.com", "b.com"], new Set(["b.com"]));
    assert.equal(rules[0].condition.urlFilter, "||a.com^");
    assert.deepEqual(rules.map((r) => r.action.type), ["block", "redirect"]);
    assert.equal(normalizeDomain("https://www.X.com/home"), "x.com");
    assert.equal(normalizeDomain("*"), null);
  });
  it("ships a Manifest V3 file without broad required host access", () => {
    const manifest = JSON.parse(readFileSync("extension/static/manifest.json", "utf8"));
    assert.equal(manifest.manifest_version, 3);
    assert.ok(manifest.host_permissions.every((p: string) => /localhost|127\.0\.0\.1/.test(p)));
    assert.ok(!manifest.permissions.includes("tabs"));
  });
});
