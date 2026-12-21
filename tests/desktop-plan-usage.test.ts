import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { defaultSettings, PROTOCOL_VERSION, type MoguriSdk, type PlanSubscription, type Snapshot } from "@moguri-dev/sdk";
import { AboutVersions } from "../apps/desktop/src/AboutSettings.tsx";
import { PlanRing, PlanUsageButton, PlanUsageDetails } from "../apps/desktop/src/PlanUsage.tsx";

const now = Date.now(), at = (ms: number) => new Date(now + ms).toISOString(), hour = 3_600_000;
const codex: PlanSubscription = { id: "codex-agent", name: "Codex", plan: "plus", source: "Generated source.", refreshable: true, error: null, windows: [
  { id: "five", model: null, minutes: 300, status: null, usedPercent: 50, resetsAt: at(hour), observedAt: at(0) },
  { id: "fable", model: "Fable", minutes: 10080, status: null, usedPercent: 90, resetsAt: at(hour), observedAt: at(0) },
  { id: "old", model: null, minutes: 10080, status: "rejected", usedPercent: 99, resetsAt: at(-hour), observedAt: at(-2 * hour) }] };
const copilot: PlanSubscription = { id: "github-copilot", name: "GitHub Copilot", plan: null, source: "Generated reason.", refreshable: false, error: null, windows: [] };
const snapshot = (planUsage?: PlanSubscription[]) => ({ settings: { values: defaultSettings(), revision: 1 }, planUsage }) as unknown as Snapshot;
const button = (planUsage?: PlanSubscription[]) => renderToStaticMarkup(createElement(PlanUsageButton, { sdk: {} as MoguriSdk, snapshot: snapshot(planUsage) }));

test("the plan circle says what is left, how many plans it covers and when one is nearly used", () => {
  assert.equal(button(), "", "nothing is shown without a subscription");
  assert.match(button([codex, copilot]), /aria-label="Plan usage: 50% left, 1 of 2 plans reported\. A limit is nearly used"/);
  assert.match(button([copilot]), /aria-label="Plan usage unknown"/);
  const unknown = renderToStaticMarkup(createElement(PlanRing, { left: null, warning: false })), empty = renderToStaticMarkup(createElement(PlanRing, { left: 0, warning: true }));
  assert.match(unknown, /data-unknown="true"/); assert.doesNotMatch(unknown, /plan-ring-left/);
  assert.doesNotMatch(empty, /data-unknown|plan-ring-left/);
});

test("the details keep each plan's limits, source and unknown values apart", () => {
  const html = renderToStaticMarkup(createElement(PlanUsageDetails, { sdk: {} as MoguriSdk, snapshot: snapshot([codex, copilot]), now }));
  assert.match(html, /aria-label="Codex plan"><h3>Codex<small> plus<\/small>/);
  assert.match(html, /role="meter" aria-label="5-hour limit"[^>]*aria-valuenow="50" aria-valuetext="50% used"/);
  assert.match(html, /data-plan-warning="true"><div><span>Fable weekly limit<\/span><span>90% used/);
  assert.match(html, /<span>Weekly limit<\/span><span>Reset since the last report<\/span><\/div><span class="fine-print">Reported/);
  assert.match(html, /aria-label="GitHub Copilot plan">.*<p>Unknown<\/p><p class="fine-print">Generated reason\./);
  assert.match(html, /<option value="80" selected="">80% used/);
});

test("the About popover lists the app, TUI, SDK and protocol versions", () => {
  const html = renderToStaticMarkup(createElement(AboutVersions, { about: { desktop: { name: "Moguri desktop", version: "9.8.7", commit: null }, tui: null,
    runtimes: { electron: "1", chrome: "1", node: "1", platform: "generated" } } }));
  assert.match(html, new RegExp(String.raw`<dt>App<\/dt><dd>9\.8\.7<\/dd><dt>TUI and CLI<\/dt><dd>Not bundled<\/dd><dt>SDK<\/dt><dd>[^<]+<\/dd><dt>Protocol<\/dt><dd>${PROTOCOL_VERSION}</dd>`));
});
