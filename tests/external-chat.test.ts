import assert from "node:assert/strict";
import test from "node:test";
import type { ExternalChatTurn } from "@moguri-dev/sdk";
import { externalActivity, externalNavigation, externalResponse, externalTurnInfo, externalUsage } from "../apps/desktop/src/external-chat.ts";

const turn = (number: number, text = `Answer ${number}`): ExternalChatTurn => ({ id: `t${number}`, prompt: { text: `Prompt ${number}`, images: 0, at: "2030-01-01T10:00:00.000Z", automatic: number === 3 },
  parts: [{ kind: "text", id: `p${number}`, text, at: null }], models: ["claude-generated-1"], usage: { inputTokens: 100, outputTokens: 10, cacheReadTokens: 80, cacheWriteTokens: 5, calls: 1 }, startedAt: "2030-01-01T10:00:00.000Z", finishedAt: "2030-01-01T10:00:05.000Z" });
test("transcript parts fit the normal chat's activity rows, turn information and navigation", () => {
  const row = externalActivity("s", "t1", { kind: "tool", id: "c1", name: "Bash", activity: "command", label: "Run command", subject: "npm test", status: "failed", arguments: "{}", result: "ü", clipped: false,
    startedAt: "2030-01-01T10:00:00.000Z", finishedAt: "2030-01-01T10:00:02.000Z" }, 4);
  assert.deepEqual([row.kind, row.label, row.subject, row.status, row.durationMs, row.outputBytes, row.sequence], ["command", "Run command", "npm test", "failed", 2000, 2, 4]);
  const info = externalTurnInfo("s", turn(1), 1234);
  assert.deepEqual([info.estimate?.inputTokens, info.estimate?.harnessCalls, info.usage.calls, info.context?.estimatedTokens, info.durationMs], [100, 1, 0, 1234, 5000]);
  assert.equal(externalResponse(turn(1)), "Answer 1");
  assert.equal(externalUsage([turn(1), turn(2)])?.inputTokens, 200);
  assert.deepEqual(externalNavigation("p", "s", [turn(2), turn(3)]).map((entry) => entry.id), ["prompt-t2"], "automatic turns are not prompts");
});
