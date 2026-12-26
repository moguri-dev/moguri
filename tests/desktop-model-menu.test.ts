import assert from "node:assert/strict";
import test from "node:test";
import type { ModelInfo, ModelProvider, MoguriSdk, Snapshot } from "@moguri-dev/sdk";
import { modelMenuGroups, readCollapsedProviders, saveCollapsedProviders } from "../apps/desktop/src/model-menu-groups.ts";
import { searchModelIds, setSearchableModels } from "../apps/desktop/src/model-search.ts";
import { matchingChoices } from "../apps/desktop/src/SelectSearch.tsx";
import { AGENT_SIGN_IN_RECHECK_MS, recheckAgentSignIn, signedOutAgentHarnesses } from "../apps/desktop/src/agent-sign-in.ts";

const provider = (id: string, name: string, scope: ModelProvider["scope"], status: ModelProvider["status"] = "connected", diagnostic: string | null = null, enabled = true) =>
  ({ id, name, scope, status, diagnostic, enabled, source: scope === "agent" ? "claude-agent" : "local", endpointId: null }) as ModelProvider;
const model = (id: string, providerId: string | undefined, extra: Partial<ModelInfo> = {}) =>
  ({ id, name: `Generated ${id}`, providerId, source: "local", contextWindow: 8192, ...extra }) as ModelInfo;
const snapshotOf = (providers: ModelProvider[]) =>
  ({ provider: { models: [], catalogue: { providers, models: [] } }, modelPrices: {} }) as unknown as Snapshot;
const storage = () => {
  const values = new Map<string, string>();
  return { values, getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
};

test("the composer model menu keeps Kupo pinned and groups other models by provider in first-seen order", () => {
  const snapshot = snapshotOf([provider("generated-local", "Generated local", "local"), provider("claude-agent", "Claude Agent", "agent")]);
  const kupo = model("kupo", undefined, { synthetic: true });
  const { pinned, groups } = modelMenuGroups(snapshot, [model("b", "claude-agent"), kupo, model("a", "generated-local"), model("c", "claude-agent")]);
  assert.deepEqual(pinned, [kupo]);
  assert.deepEqual(groups.map((group) => [group.id, group.name, group.models.map((entry) => entry.id)]),
    [["claude-agent", "Claude Agent", ["b", "c"]], ["generated-local", "Generated local", ["a"]]]);
});

test("a query keeps provider groups, finds models by ID, provider, AI lab and words in any order, and drops empty groups", () => {
  const snapshot = snapshotOf([provider("generated-local", "Generated workshop", "local"), provider("claude-agent", "Claude Agent", "agent")]);
  const kupo = model("kupo", undefined, { name: "Kupo", synthetic: true });
  const models = [model("b", "claude-agent", { name: "Generated Sonnet large" }), kupo, model("a", "generated-local", { name: "Generated small" }),
    model("c", "claude-agent", { name: "Generated Sonnet small" }), model("vendor/generated-d", "generated-local", { name: "Generated tiny" })];
  const ids = (query: string) => { const found = modelMenuGroups(snapshot, models, query); return { pinned: found.pinned.map((entry) => entry.id), groups: found.groups.map((group) => [group.id, group.models.map((entry) => entry.id)]) }; };
  assert.deepEqual(ids("  "), { pinned: ["kupo"], groups: [["claude-agent", ["b", "c"]], ["generated-local", ["a", "vendor/generated-d"]]] }, "a blank query changes nothing");
  assert.deepEqual(ids("small sonnet"), { pinned: [], groups: [["claude-agent", ["c"]]] }, "all words, any order; the other group is dropped");
  assert.deepEqual(ids("workshop"), { pinned: [], groups: [["generated-local", ["a", "vendor/generated-d"]]] }, "the provider's shown name");
  assert.deepEqual(ids("vendor/generated-d"), { pinned: [], groups: [["generated-local", ["vendor/generated-d"]]] }, "the model ID");
  assert.deepEqual(ids("vendor"), { pinned: [], groups: [["generated-local", ["vendor/generated-d"]]] }, "the AI lab in the ID");
  assert.deepEqual(ids("small"), { pinned: [], groups: [["claude-agent", ["c"]], ["generated-local", ["a"]]] }, "groups keep their order");
  assert.deepEqual(ids("kupo"), { pinned: ["kupo"], groups: [] });
  assert.deepEqual(ids("generated absent"), { pinned: [], groups: [] });
  assert.ok(modelMenuGroups(snapshot, models, "small").groups.every((group) => group.kind === "provider"), "every group names its kind, so another kind can go before the providers");
});

test("searchable model selects match the option text or the shared model search, and other selects only their text", () => {
  const snapshot = snapshotOf([provider("generated-local", "Generated workshop", "local")]);
  snapshot.provider.models = [model("vendor/generated-d", "generated-local", { name: "Generated tiny" }), model("a", "generated-local", { name: "Generated small" })];
  const choices: { value: string; label: string; modelId: string | null }[] = [{ value: "", label: "Use the chat's model", modelId: null },
    { value: "vendor/generated-d", label: "Generated tiny", modelId: "vendor/generated-d" }, { value: "a", label: "Generated small", modelId: "a" }];
  const values = (query: string) => matchingChoices(choices, query).map((choice) => choice.value);
  assert.deepEqual(values("tiny"), ["vendor/generated-d"], "no snapshot: option text only");
  assert.deepEqual(values("vendor"), []);
  setSearchableModels(snapshot);
  try {
    assert.deepEqual(searchModelIds(["a", "vendor/generated-d", "generated-unknown"], "workshop"), new Set(["a", "vendor/generated-d"]));
    assert.deepEqual(searchModelIds([], "workshop"), new Set());
    assert.deepEqual(values("vendor"), ["vendor/generated-d"], "the model ID");
    assert.deepEqual(values("workshop"), ["vendor/generated-d", "a"], "the provider name, in option order");
    assert.deepEqual(values("tiny generated"), ["vendor/generated-d"], "words in any order");
    assert.deepEqual(values("chat's"), [""], "a non-model option still matches its text");
    assert.deepEqual(values("generated absent"), []);
  } finally { setSearchableModels(null); }
  assert.deepEqual(values("workshop"), [], "cleared with the snapshot");
});

test("collapsed model providers are remembered per profile and unreadable storage never blocks the menu", () => {
  const cache = storage();
  saveCollapsedProviders(cache, "default", ["claude-agent"]);
  assert.deepEqual(readCollapsedProviders(cache, "default"), ["claude-agent"]);
  assert.deepEqual(readCollapsedProviders(cache, "other"), []);
  cache.values.set("moguri.modelMenu.collapsed.default", "{not json");
  assert.deepEqual(readCollapsedProviders(cache, "default"), []);
  assert.deepEqual(readCollapsedProviders(undefined, "default"), []);
  const warn = console.warn; console.warn = () => {};
  try { assert.doesNotThrow(() => saveCollapsedProviders({ setItem: () => { throw new Error("Generated quota"); } }, "default", [])); }
  finally { console.warn = warn; }
});

test("only enabled, signed-out agent harnesses trigger one throttled refresh", async () => {
  const signedOut = provider("claude-agent", "Claude Agent", "agent", "disconnected", "Generated: installed but not signed in.");
  let snapshot = snapshotOf([signedOut, provider("off", "Disabled agent", "agent", "disconnected", "Generated diagnostic", false),
    provider("idle", "Disabled agent", "agent", "disconnected"), provider("generated-local", "Generated local", "local", "error", "Generated local error")]);
  assert.deepEqual(signedOutAgentHarnesses(snapshot).map((entry) => entry.id), ["claude-agent"]);
  let refreshes = 0, release = () => {};
  const sdk = { getState: () => ({ snapshot }), models: { refresh: () => { refreshes++; return new Promise<void>((resolve) => { release = resolve; }); } } } as unknown as MoguriSdk;
  assert.equal(recheckAgentSignIn(sdk, "generated", 1_000), true);
  assert.equal(recheckAgentSignIn(sdk, "generated", 1_000 + AGENT_SIGN_IN_RECHECK_MS), false, "an in-flight check is never duplicated");
  release(); await new Promise((resolve) => setImmediate(resolve));
  assert.equal(recheckAgentSignIn(sdk, "generated", 1_001), false, "checks are throttled");
  assert.equal(recheckAgentSignIn(sdk, "generated", 1_000 + AGENT_SIGN_IN_RECHECK_MS), true);
  release(); await new Promise((resolve) => setImmediate(resolve));
  snapshot = snapshotOf([provider("claude-agent", "Claude Agent", "agent")]);
  assert.equal(recheckAgentSignIn(sdk, "generated", 1_000 + 3 * AGENT_SIGN_IN_RECHECK_MS), false, "a signed-in harness is never rechecked");
  assert.equal(refreshes, 2);
});

test("a failed automatic check is logged, not thrown", async () => {
  const snapshot = snapshotOf([provider("claude-agent", "Claude Agent", "agent", "error", "Generated probe failure")]);
  const logged: unknown[] = [], error = console.error; console.error = (...args: unknown[]) => { logged.push(args); };
  try {
    const sdk = { getState: () => ({ snapshot }), models: { refresh: () => Promise.reject(new Error("Generated refresh failure")) } } as unknown as MoguriSdk;
    assert.equal(recheckAgentSignIn(sdk, "generated", 0), true);
    await new Promise((resolve) => setImmediate(resolve));
    assert.match(JSON.stringify(logged), /Generated refresh failure/);
  } finally { console.error = error; }
});
