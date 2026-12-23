import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { KupoDecisionModel, MoguriSdk, RoutingDecision } from "@moguri-dev/sdk";
import { TurnActions } from "../apps/desktop/src/ChatActivity.tsx";
import { decisionLatency, KupoDecisionModelField, KupoDecisionSummary } from "../apps/desktop/src/KupoDecision.tsx";

const slow = (latencyMs: number | null) => ({ code: "local-decision-model-slow" as const, modelId: "generated-local", latencyMs, message: "Generated notice: local decision models are usually slower." });
const hosted: KupoDecisionModel = { modelId: "generated-hosted", name: "Generated hosted", location: "hosted", environments: ["Local", "Remote"], reason: null, warning: null };
const local: KupoDecisionModel = { modelId: "generated-local", name: "Generated local", location: "local", environments: ["Local"], reason: null, warning: slow(null) };
const blocked: KupoDecisionModel = { modelId: "generated-blocked", name: "Generated blocked", location: "hosted", environments: [], reason: "Generated reason: this policy does not allow hosted data.", warning: null };
const field = (props: Partial<Parameters<typeof KupoDecisionModelField>[0]> = {}) => renderToStaticMarkup(createElement(KupoDecisionModelField,
  { selectedId: null, choices: [hosted, local, blocked], error: "", disabled: false, save: () => {}, retry: () => {}, ...props }));
const option = (html: string, id: string) => html.match(new RegExp(`<option[^>]*value="${id}"[^>]*>[^<]*`))?.[0] ?? "";

test("the decision model picker offers Automatic first, marks local models as slower and blocks unusable ones with their reason", () => {
  const html = field();
  assert.match(html, /<select aria-label="Kupo decision model"><option value="" selected="">Automatic/);
  assert.match(option(html, hosted.modelId), /Generated hosted \/ hosted \/ Local, Remote host$/); assert.doesNotMatch(option(html, hosted.modelId), /disabled/);
  assert.match(option(html, local.modelId), /Generated local \/ local, usually slower \/ Local$/); assert.doesNotMatch(option(html, local.modelId), /disabled/);
  assert.match(option(html, blocked.modelId), /disabled=""/); assert.match(option(html, blocked.modelId), /Generated blocked \/ hosted \/ unavailable$/);
  assert.match(html, /<summary>Why 1 model can(?:'|&#x27;)t decide<\/summary>.*Generated blocked.*Generated reason: this policy does not allow hosted data\./);
  assert.doesNotMatch(html, /Generated notice/, "no warning before a local model is chosen");
});

test("the chosen decision model shows the SDK's slow warning, or why it can no longer decide", () => {
  assert.match(field({ selectedId: local.modelId }), /data-alert-tone="warning".*Generated notice: local decision models are usually slower\./);
  assert.doesNotMatch(field({ selectedId: hosted.modelId }), /app-alert/);
  assert.match(field({ selectedId: blocked.modelId }), /data-alert-tone="warning".*Generated reason/);
  const missing = field({ selectedId: "generated-removed" });
  assert.match(option(missing, "generated-removed"), /disabled="".*Saved unavailable model: generated-removed/);
  assert.match(missing, /data-alert-tone="warning".*generated-removed/);
});

test("a failed or pending decision model query says so and never hides or replaces the saved choice", () => {
  const failed = field({ selectedId: local.modelId, choices: null, error: "Generated service failure." });
  assert.match(failed, /role="alert".*Generated service failure\./); assert.match(failed, /Try again/);
  assert.match(option(failed, local.modelId), /generated-local/); assert.match(option(failed, ""), /Automatic/);
  assert.doesNotMatch(failed, /Saved unavailable model/);
  const loading = field({ selectedId: local.modelId, choices: null });
  assert.match(loading, /role="status">Reading decision models/); assert.doesNotMatch(loading, /role="alert"/);
  assert.match(field({ disabled: true }), /<select[^>]*disabled=""/);
});

const decision: RoutingDecision = { modelId: "generated-local", location: "local", latencyMs: 7321, warnings: [slow(7321)] };
test("a routed turn reports its measured decision latency and every warning", () => {
  assert.equal(decisionLatency(7321), "7.32 s"); assert.equal(decisionLatency(4), "0.00 s");
  const summary = renderToStaticMarkup(createElement(KupoDecisionSummary, { decision, name: "Generated local" }));
  assert.match(summary, /Generated local/); assert.match(summary, /7\.32 s/); assert.match(summary, /data-alert-tone="warning".*Generated notice/);
});

test("the transcript shows a finished turn's decision warnings without opening anything, and stays quiet without them", () => {
  const turn = (value?: RoutingDecision) => renderToStaticMarkup(createElement(TurnActions, { sdk: { profileId: "generated" } as MoguriSdk, sessionId: "generated-session", turnId: "generated-turn", info: undefined, canCopy: false, decision: value }));
  assert.match(turn(decision), /Generated notice: local decision models are usually slower\./);
  assert.doesNotMatch(turn({ ...decision, warnings: [] }), /turn-decision/); assert.doesNotMatch(turn(), /turn-decision/);
});
