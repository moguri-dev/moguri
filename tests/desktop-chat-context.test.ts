import assert from "node:assert/strict";
import test from "node:test";
import type { ExternalChatTurn, ProviderState, Session, Snapshot } from "@moguri-dev/sdk";
import { externalCommands } from "../apps/desktop/src/external-chat.ts";
import { limitContinuation } from "../apps/desktop/src/limit-reset.ts";
import { chatPullRequests } from "../apps/desktop/src/pr-marks.ts";
import { consoleOrder } from "../apps/desktop/src/run-command.ts";
import { savedModelSetting } from "../apps/desktop/src/saved-model.ts";

const url = (number: number) => `https://github.com/generated-owner/generated-repo/pull/${number}`;

test("a command looks for a free console in the shown one first, then the newest", () => {
  assert.deepEqual(consoleOrder(["one", "two", "three"], "two"), ["two", "three", "one"]);
  assert.deepEqual(consoleOrder(["one", "two"], undefined), ["two", "one"]);
});

test("a chat's pull requests include the ones its own commands opened, except detached ones", () => {
  const call = (id: string, number: number) => [
    { id: `m-${id}`, role: "assistant", text: "", timestamp: "2026-01-02T10:00:00.000Z", toolCalls: [{ id, name: "Bash", arguments: { command: "gh pr create --fill" }, harness: "claude-agent" }] },
    { id, role: "tool", text: `${url(number)}\n`, timestamp: "2026-01-02T10:00:01.000Z", outcome: "completed" }];
  const session = { id: "generated", projectId: null, prUrl: null, prUrls: [], prDetached: [{ url: url(2), at: "2026-01-02T10:00:02.000Z", actor: "user", mergedAt: null }], messages: [...call("a", 1), ...call("b", 2), ...call("c", 3)] } as unknown as Session;
  assert.deepEqual(chatPullRequests(session, { sessions: [session], managedWorkspaces: [], issues: [], changeSets: [] } as unknown as Snapshot), [url(1), url(3)]);
});

test("an external session's commands show their status and say when their output is cut", () => {
  const part = (id: string, activity: string, status: string, result: string | null, clipped = false) => ({ kind: "tool", id, name: "Bash", activity, label: "Ran a command", subject: `echo ${id}`, status, arguments: "{}", result, clipped, startedAt: null, finishedAt: null });
  const turn = { id: "t", startedAt: "2026-01-02T10:00:00.000Z", parts: [part("a", "command", "completed", "done"), part("b", "read", "completed", "file"), part("c", "command", "unknown", "long", true), part("d", "command", "running", null)] } as unknown as ExternalChatTurn;
  assert.deepEqual(externalCommands([turn]).map(({ id, command, status, output }) => [id, command, status, output]), [["a", "echo a", "completed", "done"],
    ["c", "echo c", "not reported", "long\n[cut here; the whole output is in Claude Code]"], ["d", "echo d", "running", ""]]);
});

test("a chat's own choice to continue after a limit wins over the profile's", () => {
  assert.equal(limitContinuation({}, {}), true);
  assert.equal(limitContinuation({}, { continueAfterLimit: false }), false);
  assert.equal(limitContinuation({ continueAtReset: true }, { continueAfterLimit: false }), true);
  assert.equal(limitContinuation({ continueAtReset: false }, {}), false);
});

test("a saved model's problem links to the switch that solves it, and to nothing while Moguri is still checking", () => {
  const state = { catalogue: { providers: [{ id: "generated-provider", name: "Generated Provider" }], models: [{ apiModelId: "generated-model", offerings: [{ model: { id: "hosted.generated-model" } }] }] } } as unknown as ProviderState;
  const problem = (reason: "model-off" | "provider-off" | "disconnected" | "checking" | "not-offered", setting: "models" | "providers" | null) => ({ reason, setting, message: "Generated.", providerId: "generated-provider" });
  assert.deepEqual(savedModelSetting(state, problem("model-off", "models"), "hosted.generated-model"), { href: "#settings/providers/enable-model-generated-model", label: "Open model settings" });
  assert.equal(savedModelSetting(state, problem("provider-off", "providers"), "hosted.generated-model")?.href, "#settings/providers/enable-provider-generated-provider");
  assert.equal(savedModelSetting(state, problem("checking", null), "hosted.generated-model"), null);
  assert.equal(savedModelSetting({ catalogue: undefined } as unknown as ProviderState, problem("disconnected", "providers"), "x")?.href, "#settings/providers");
});
