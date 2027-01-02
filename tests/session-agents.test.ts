import assert from "node:assert/strict";
import test from "node:test";
import type { ModelInfo, ModelProvider, Snapshot } from "@moguri-dev/sdk";
import { sessionAgentFailure, sessionAgents } from "../apps/desktop/src/session-agents.ts";

const provider = (id: string, extra: Partial<ModelProvider> = {}) => ({ id, name: id, scope: "agent", status: "connected", enabled: true, diagnostic: null, ...extra }) as ModelProvider;
const model = (id: string, providerId: string, extra: Partial<ModelInfo> = {}) => ({ id, name: id, providerId, ...extra }) as ModelInfo;
const snapshot = (providers: ModelProvider[], models: ModelInfo[], favoriteModels: string[] = []) =>
  ({ provider: { models, catalogue: { providers, models: [] } }, settings: { values: { favoriteModels } } }) as unknown as Snapshot;

test("agents that are on, signed in and offer a model can start a session", () => {
  const agents = sessionAgents(snapshot([provider("codex-agent"), provider("claude-agent"), provider("gemini-agent", { enabled: false }), provider("antigravity-agent", { status: "error" }), provider("generated-local")],
    [model("claude-agent.old", "claude-agent", { older: true }), model("claude-agent.new", "claude-agent"), model("codex-agent.one", "codex-agent"), model("gemini-agent.one", "gemini-agent"), model("generated", "generated-local")]));
  assert.deepEqual(agents.map(({ product, modelId }) => [product, modelId]), [["Claude Code", "claude-agent.new"], ["Codex", "codex-agent.one"]]);
  assert.deepEqual(sessionAgents(snapshot([provider("claude-agent")], [])), []);
  assert.deepEqual(sessionAgents({ provider: { models: [] }, settings: { values: {} } } as unknown as Snapshot), []);
});

test("a starred model is the one an agent starts on", () => {
  const [agent] = sessionAgents(snapshot([provider("claude-agent")], [model("claude-agent.a", "claude-agent"), model("claude-agent.b", "claude-agent")], ["claude-agent.b"]));
  assert.equal(agent!.modelId, "claude-agent.b");
});

test("a project whose chats start elsewhere says what to change, and other failures stay as they are", () => {
  const other = new Error("Generated failure");
  assert.equal(sessionAgentFailure(other, "Codex"), other);
  assert.match((sessionAgentFailure(Object.assign(new Error("Generated"), { code: "model_env" }), "Codex") as Error).message, /^Codex runs only in Local/);
});
