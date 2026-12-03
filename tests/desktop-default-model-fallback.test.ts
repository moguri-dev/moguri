import assert from "node:assert/strict";
import test from "node:test";
import type { Session, Snapshot } from "@moguri-dev/sdk";
import { defaultModelFallback } from "../apps/desktop/src/default-model-fallback.ts";

const snapshot = (global: object, profile: object = {}, project?: object) => ({
  settings: { values: { startup: { global, profile } } },
  projectConfigurations: project ? [{ projectId: "generated-project", values: { defaults: project } }] : [],
}) as unknown as Snapshot;
const chat = (source: string, modelId = "generated-latest", messages: unknown[] = []) =>
  ({ defaults: { sources: { modelId: source } }, controls: { modelId }, projectId: "generated-project", messages }) as unknown as Session;

test("a new chat started on the latest chat's model names the retired default and where it is saved", () => {
  assert.deepEqual(defaultModelFallback(chat("last-used"), snapshot({ modelId: "generated-retired" })), { retiredModelId: "generated-retired", scope: "global" });
  assert.deepEqual(defaultModelFallback(chat("last-used"), snapshot({ modelId: "generated-a" }, { modelId: "generated-retired" })), { retiredModelId: "generated-retired", scope: "profile" });
  assert.deepEqual(defaultModelFallback(chat("last-used"), snapshot({}, {}, { modelId: "generated-retired" })), { retiredModelId: "generated-retired", scope: "project" });
});

test("ordinary last-used chats, chosen defaults and started chats show no prompt", () => {
  assert.equal(defaultModelFallback(chat("last-used"), snapshot({})), null);
  assert.equal(defaultModelFallback(chat("global", "generated-retired"), snapshot({ modelId: "generated-retired" })), null);
  assert.equal(defaultModelFallback(chat("last-used", "generated-latest", [{}]), snapshot({ modelId: "generated-retired" })), null);
});
