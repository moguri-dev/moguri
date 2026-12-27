import assert from "node:assert/strict";
import test from "node:test";
import type { ModelInfo, ModelProvider, MoguriSdk, Snapshot } from "@moguri-dev/sdk";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { modelGroups, modelMenuGroups, readCollapsedProviders, saveCollapsedProviders, STARRED_GROUP_ID } from "../apps/desktop/src/model-menu-groups.ts";
import { GroupedModelList, modelListItems } from "../apps/desktop/src/GroupedModelList.tsx";
import { ModelChoices } from "../apps/desktop/src/ModelChoices.tsx";
import { KupoProviderChoices } from "../apps/desktop/src/KupoProviderChoices.tsx";
import { UltracodeControl } from "../apps/desktop/src/UltracodeControl.tsx";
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

test("starred models form the first group and stay under their provider; the same model from two providers is two entries", () => {
  const snapshot = snapshotOf([provider("generated-local", "Generated workshop", "local"), provider("generated-other", "Generated other", "local")]);
  const kupo = model("kupo", undefined, { name: "Kupo", synthetic: true });
  const models = [model("local.generated-local.shared", "generated-local", { name: "Generated shared", apiModelId: "shared" }), kupo,
    model("local.generated-other.shared", "generated-other", { name: "Generated shared", apiModelId: "shared" }), model("a", "generated-local", { name: "Generated small" })];
  const shape = (query = "") => { const found = modelMenuGroups(snapshot, models, query); return { pinned: found.pinned.map((entry) => entry.id), groups: found.groups.map((group) => [group.kind, group.name, group.models.map((entry) => entry.id)]) }; };
  const providers = [["provider", "Generated workshop", ["local.generated-local.shared", "a"]], ["provider", "Generated other", ["local.generated-other.shared"]]];
  assert.deepEqual(shape(), { pinned: ["kupo"], groups: providers }, "no stars, no Starred group");
  snapshot.settings = { values: { favoriteModels: ["local.generated-other.shared", "generated-removed", "kupo"] } } as Snapshot["settings"];
  assert.deepEqual(shape(), { pinned: ["kupo"], groups: [["starred", "Starred", ["local.generated-other.shared"]], ...providers] }, "one provider's offering is starred; a stale ID shows nothing");
  assert.deepEqual(shape("small"), { pinned: [], groups: [["provider", "Generated workshop", ["a"]]] }, "a search drops an empty Starred group");
  assert.deepEqual(shape("other"), { pinned: [], groups: [["starred", "Starred", ["local.generated-other.shared"]], ["provider", "Generated other", ["local.generated-other.shared"]]] });
  assert.deepEqual(modelGroups(snapshot, models).map((group) => group.id), [STARRED_GROUP_ID, "generated-local", "generated-other"]);
});

test("model dropdowns list Kupo, then Starred, then each provider's models, and name a shared model once per provider", () => {
  const snapshot = snapshotOf([provider("generated-local", "Generated workshop", "local"), provider("generated-other", "Generated other", "local")]);
  snapshot.settings = { values: { favoriteModels: ["b"] } } as Snapshot["settings"];
  const models = [model("a", "generated-local", { name: "Generated shared" }), model("kupo", undefined, { name: "Kupo", synthetic: true }), model("b", "generated-other", { name: "Generated shared" })];
  const html = renderToStaticMarkup(createElement("select", null, createElement(ModelChoices, { snapshot, models, disabled: (entry: ModelInfo) => entry.id === "a", label: (entry: ModelInfo) => `${entry.name} / ${entry.id}` })));
  assert.equal(html, '<select><option value="kupo" data-model-id="kupo">Kupo / kupo</option>' +
    '<optgroup label="Starred" data-model-group="starred"><option value="b" data-model-id="b">Generated shared / b</option></optgroup>' +
    '<optgroup label="Generated workshop" data-model-group="provider"><option value="a" data-model-id="a" disabled="">Generated shared / a</option></optgroup>' +
    '<optgroup label="Generated other" data-model-group="provider"><option value="b" data-model-id="b">Generated shared / b</option></optgroup></select>');
});

test("older versions leave the main list for their provider's More models part, stay in Starred, and are found by search", () => {
  const snapshot = snapshotOf([provider("claude-agent", "Claude Agent", "agent"), provider("anthropic", "Anthropic API", "hosted")]);
  const models = [model("claude-agent.opus", "claude-agent", { name: "Claude Agent / Opus 9.2", family: "opus" }), model("claude-agent.claude-opus-9-1", "claude-agent", { name: "Claude Agent / Opus 9.1", family: "opus", older: true }),
    model("anthropic.opus-9-1", "anthropic", { name: "Generated Opus 9.1", family: "opus", older: true }), model("anthropic.opus-9-2", "anthropic", { name: "Generated Opus 9.2", family: "opus" })];
  const shape = (query = "") => modelMenuGroups(snapshot, models, query).groups.map((group) => [group.id, group.models.map((entry) => entry.id), group.older.map((entry) => entry.id)]);
  assert.deepEqual(shape(), [["claude-agent", ["claude-agent.opus"], ["claude-agent.claude-opus-9-1"]], ["anthropic", ["anthropic.opus-9-2"], ["anthropic.opus-9-1"]]]);
  assert.deepEqual(shape("opus 9.1"), [["claude-agent", [], ["claude-agent.claude-opus-9-1"]], ["anthropic", [], ["anthropic.opus-9-1"]]], "a group with only older matches stays");
  snapshot.settings = { values: { favoriteModels: ["claude-agent.claude-opus-9-1"] } } as Snapshot["settings"];
  assert.deepEqual(shape()[0], ["starred", ["claude-agent.claude-opus-9-1"], []], "a starred older version is a first-level choice");
  const html = renderToStaticMarkup(createElement("select", null, createElement(ModelChoices, { snapshot, models })));
  assert.deepEqual([...html.matchAll(/<optgroup label="([^"]+)" data-model-group="([^"]+)">(.*?)<\/optgroup>/g)].map((match) => [match[1], match[2], match[3]!.match(/value="[^"]+"/g)!.length]),
    [["Starred", "starred", 1], ["Claude Agent", "provider", 1], ["Claude Agent / More models", "older", 1], ["Anthropic API", "provider", 1], ["Anthropic API / More models", "older", 1]]);
  assert.doesNotMatch(renderToStaticMarkup(createElement("select", null, createElement(ModelChoices, { snapshot, models: models.slice(1, 2) }))), /label="Claude Agent" /, "no empty group");
});

test("grouped model lists close their older versions, except the ones a setting already uses", () => {
  const snapshot = snapshotOf([provider("claude-agent", "Claude Agent", "agent")]);
  const items = modelListItems(snapshot, [model("a-old", "claude-agent", { older: true }), model("b-new", "claude-agent"), model("c-old", "claude-agent", { older: true })]);
  const shown = (props: Partial<Parameters<typeof GroupedModelList>[0]>) => [...renderToStaticMarkup(createElement(GroupedModelList, { label: "Generated", items, defaultOpen: true, row: ({ model }) => createElement("i", null, model.id), ...props })).matchAll(/<i>([^<]+)<\/i>|(More models)/g)].map((match) => match[1] ?? match[2]);
  assert.deepEqual(shown({}), ["b-new", "More models"]);
  assert.deepEqual(shown({ chosen: ({ model }) => model.id === "c-old" }), ["b-new", "More models", "c-old"]);
  assert.deepEqual(shown({ query: "old" }), ["b-new", "More models", "a-old", "c-old"], "a query opens the part");
});

test("Kupo settings offer a provider choice only for models two or more providers offer", () => {
  const choices = [{ apiModelId: "shared", name: "Generated shared", preferredModelId: "b", offerings: [
    { modelId: "a", providerId: "generated-local", providerName: "Generated workshop", preferred: false }, { modelId: "b", providerId: "generated-other", providerName: "Generated other", preferred: true }] }];
  const render = (list: typeof choices) => renderToStaticMarkup(createElement(KupoProviderChoices,
    { sdk: { models: { providerChoices: () => list } } as unknown as MoguriSdk, snapshot: { settings: { revision: 1 } } as Snapshot, disabled: false }));
  assert.equal(render([]), "");
  const html = render(choices);
  assert.match(html, /aria-label="Kupo model providers"/);
  assert.match(html, /<select aria-label="Kupo provider for shared"><option value="a" data-model-id="a">Generated workshop<\/option><option value="b" data-model-id="b" selected="">Generated other<\/option><\/select>/);
});

test("the Ultracode switch shows only for models that accept it and reflects the chat's control", () => {
  const render = (ultracode: boolean | undefined, on: boolean) => renderToStaticMarkup(createElement(UltracodeControl, { model: { ultracode }, on, disabled: false, change: () => {} }));
  assert.equal(render(undefined, true), ""); assert.equal(render(false, true), "");
  assert.equal(renderToStaticMarkup(createElement(UltracodeControl, { model: undefined, on: false, disabled: false, change: () => {} })), "");
  assert.match(render(true, false), /<input type="checkbox" role="switch" aria-label="Ultracode"\/>Ultracode/);
  assert.match(render(true, true), /<input type="checkbox" role="switch" aria-label="Ultracode" checked=""\/>/);
  assert.match(render(true, true), /reaches your plan limit sooner, and needs Claude Code 2\.1\.284 or later/);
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
