import assert from "node:assert/strict";
import test from "node:test";
import type { TurnInfo } from "@moguri-dev/sdk";
import { agentsOf, amountText, costLabel, totalsBySource, turnTotals } from "../apps/desktop/src/turn-totals.ts";
import { switchModelGroup } from "../apps/desktop/src/model-group-switch.ts";

const count = (value: number) => value.toLocaleString("en-US");
const turn = (modelId: string, usage: Record<string, unknown>, estimate: Record<string, unknown> | null = null) => ({ models: [{ modelId }], usage: { calls: 0, inputTokens: 0, knownInputTokens: 0, outputTokens: 0,
  knownOutputTokens: 0, estimatedUsd: 0, knownEstimatedUsd: 0, ...usage }, estimate }) as unknown as TurnInfo;
const api = turn("generated-model", { calls: 2, inputTokens: 60, knownInputTokens: 60, outputTokens: 24, knownOutputTokens: 24, estimatedUsd: 0.25, knownEstimatedUsd: 0.25 });
const agent = turn("claude-agent.opus", {}, { harnessCalls: 1, estimatedCalls: 1, inputTokens: 1000, outputTokens: 40, estimatedUsd: 0.5, knownEstimatedUsd: 0.5, knownInputTokens: 1000, knownOutputTokens: 40 });

test("a session's usage is the sum of its turns, agent turns included", () => {
  const totals = turnTotals([api, agent]);
  assert.deepEqual([totals.turns, totals.calls, totals.input.known, totals.output.known, totals.usd.known], [2, 3, 1060, 64, 0.75]);
  assert.equal(amountText(totals.input, count), "~1,060", "part of the total is an estimate");
  assert.equal(amountText(turnTotals([api, api]).input, count), "120", "provider counts stay exact");
});

test("a turn without a count makes the total incomplete instead of counting as zero", () => {
  const missing = turn("generated-model", { calls: 1, inputTokens: null, outputTokens: null, estimatedUsd: null });
  assert.equal(amountText(turnTotals([api, missing]).input, count), "60 known + unknown");
  assert.equal(amountText(turnTotals([missing]).input, count), "Not reported");
});

test("tokens an agent counted are kept apart from API tokens, and its cost is alleged", () => {
  assert.deepEqual(agentsOf(agent), ["Claude Agent"]); assert.deepEqual(agentsOf(api), []);
  assert.deepEqual(totalsBySource([api, agent, api]).map(({ source, totals }) => [source, totals.input.known]), [["API", 120], ["Claude Agent", 1000]]);
  assert.equal(costLabel(agent.estimate), "Alleged cost"); assert.equal(costLabel(api.estimate), "Est. USD");
});

test("a group switch changes only the models of that group", () => {
  const items = [{ apiModelId: "lab/one", offeringId: "router:lab/one", shared: false, on: true }, { apiModelId: "lab/two", offeringId: "router:lab/two", shared: true, on: true }];
  const start = { disabledProviders: ["generated-off"], disabledModels: ["other/model"], sources: [] };
  const off = switchModelGroup(start, items, false);
  assert.deepEqual(off, { ...start, disabledModels: ["other/model", "lab/one"], disabledOfferings: ["router:lab/two"] }, "a model other providers offer stays on with them");
  assert.deepEqual(switchModelGroup(off, items, true), { ...start, disabledOfferings: [] });
  assert.deepEqual(switchModelGroup(undefined, items.slice(0, 1), false).disabledModels, ["lab/one"]);
  assert.throws(() => switchModelGroup(undefined, Array.from({ length: 1025 }, (_, index) => ({ apiModelId: `lab/${index}`, offeringId: `router:${index}`, shared: false, on: true })), false), /At most 1024/);
});
