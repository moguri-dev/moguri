import assert from "node:assert/strict";
import test from "node:test";
import type { ExternalChat, ExternalChatTurn, MoguriSdk } from "@moguri-dev/sdk";
import { ExternalChatFeed, externalActivity, externalNavigation, externalResponse, externalTurnInfo, externalUsage } from "../apps/desktop/src/external-chat.ts";

const turn = (number: number, text = `Answer ${number}`): ExternalChatTurn => ({ id: `t${number}`, prompt: { text: `Prompt ${number}`, images: 0, at: "2030-01-01T10:00:00.000Z", automatic: number === 3 },
  parts: [{ kind: "text", id: `p${number}`, text, at: null }], models: ["claude-generated-1"], usage: { inputTokens: 100, outputTokens: 10, cacheReadTokens: 80, cacheWriteTokens: 5, calls: 1 }, startedAt: "2030-01-01T10:00:00.000Z", finishedAt: "2030-01-01T10:00:05.000Z" });
const chat = (version: string, turns: ExternalChatTurn[], nextBefore: number | null): ExternalChat => ({ version, turns, nextBefore, tasks: null, branch: "main", contextTokens: 100, pullRequests: [] });
type Query = { before?: number; from?: number; known?: string };
function feedWith(answer: (query: Query) => ExternalChat | null) {
  const queries: Query[] = [];
  const sdk = { external: { chat: async (_id: string, query: Query) => { queries.push(query); return answer(query); } } } as unknown as Pick<MoguriSdk, "external">;
  return { feed: new ExternalChatFeed(sdk, "generated"), queries };
}
const ids = (feed: ExternalChatFeed) => feed.getState().chat?.turns.map((entry) => entry.id);

test("a refresh keeps the shown start, earlier pages and unchanged turns", async () => {
  let live = chat("1", [turn(4), turn(5)], 400);
  const { feed, queries } = feedWith((query) => query.before === 400 ? chat("x", [turn(3)], 300) : query.known === live.version ? null : live);
  await feed.refresh(); await feed.loadEarlier();
  assert.deepEqual(ids(feed), ["t3", "t4", "t5"]);
  const [, kept] = feed.getState().chat!.turns;
  live = chat("2", [turn(4), turn(5, "Longer answer"), turn(6)], 400);
  await feed.refresh();
  assert.deepEqual(queries.at(-1), { known: "1", from: 400 });
  assert.deepEqual(ids(feed), ["t3", "t4", "t5", "t6"]);
  assert.equal(feed.getState().chat!.turns[1], kept, "an unchanged turn is the same object");
  assert.equal(feed.getState().chat!.nextBefore, 300);
  const state = feed.getState(); await feed.refresh();
  assert.equal(feed.getState(), state, "nothing changed, nothing is drawn");
});

test("more than one page of new messages leaves no hole", async () => {
  let live = chat("1", [turn(1)], null);
  const { feed } = feedWith((query) => query.before === 900 ? chat("x", [turn(2)], 500) : query.before === 500 ? chat("x", [turn(1)], null) : live);
  await feed.refresh();
  live = chat("2", [turn(4)], 900); await feed.refresh();
  assert.deepEqual(ids(feed), ["t1", "t2", "t4"]);
  assert.equal(feed.getState().chat!.nextBefore, null);
});

test("a failed read is shown, keeps the chat and clears with the next good one", async () => {
  let fail = false;
  const { feed } = feedWith(() => { if (fail) throw new Error("Generated read failure."); return chat(String(Math.random()), [turn(1)], null); });
  await feed.refresh(); fail = true;
  const log = console.error; console.error = () => {};
  try { await feed.refresh(); } finally { console.error = log; }
  assert.deepEqual([feed.getState().error, ids(feed)], ["Generated read failure.", ["t1"]]);
  fail = false; await feed.refresh();
  assert.equal(feed.getState().error, "");
});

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
