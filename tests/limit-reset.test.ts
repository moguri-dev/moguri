import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { MoguriSdk, Session, Snapshot } from "@moguri-dev/sdk";
import { describeContinueAll, limitChatsToContinue, limitResetChoice } from "../apps/desktop/src/limit-reset.ts";
import { InterruptedNotice } from "../apps/desktop/src/InterruptedWork.tsx";

const RESET = "2099-01-02T15:30:00.000Z";
type Limit = NonNullable<NonNullable<Session["interruption"]>["limit"]>;
const limited = (id: string, limit: Partial<Limit> = {}): Session => ({ id, title: `Generated ${id}`, messages: [], controls: { modelId: "claude-agent.sonnet" }, kind: "agent", status: "failed",
  interruption: { cause: "limit", turnId: "generated-turn", queuedItemIds: [], at: "2099-01-02T10:00:00.000Z", limit: { harness: "claude-agent", resetsAt: RESET, resumeAt: RESET, ...limit } } }) as unknown as Session;
const restarted = { id: "restarted", title: "Generated restarted", messages: [], kind: "agent", interruption: { cause: "restart", turnId: "generated-turn", queuedItemIds: [], at: "2099-01-02T10:00:00.000Z" } } as unknown as Session;
const settings = (continueAfterLimit?: boolean) => ({ interactions: { continueAfterLimit } }) as Snapshot["settings"]["values"];
const snapshotOf = (sessions: Session[], continueAfterLimit?: boolean) => ({ sessions, settings: { values: settings(continueAfterLimit) }, provider: { models: [] } }) as unknown as Snapshot;
const notice = (session: Session, snapshot: Snapshot) => renderToStaticMarkup(createElement(InterruptedNotice, { sdk: {} as MoguriSdk, snapshot, session, run: async () => {} }));

test("a chat's own choice wins over the setting, and a limit without a resume time can only be continued by the user", () => {
  assert.equal(limitResetChoice(restarted, settings()), null);
  assert.deepEqual(limitResetChoice(limited("a"), settings()), { resumeAt: RESET, automatic: true, own: false, refusal: null });
  assert.deepEqual(limitResetChoice(limited("a"), settings(false)), { resumeAt: RESET, automatic: false, own: false, refusal: null });
  assert.deepEqual(limitResetChoice(limited("a", { automatic: true }), settings(false)), { resumeAt: RESET, automatic: true, own: true, refusal: null });
  assert.deepEqual(limitResetChoice(limited("a", { automatic: false }), settings(true)), { resumeAt: RESET, automatic: false, own: true, refusal: null });
  const manual = limitResetChoice(limited("a", { resumeAt: null, resetsAt: null }), settings(true))!;
  assert.equal(manual.automatic, false); assert.equal(typeof manual.refusal, "string"); assert.ok(manual.refusal);
});

test("continue all counts only chats that can continue by themselves and are not set to", () => {
  const sessions = [limited("on"), limited("off", { automatic: false }), limited("manual", { resumeAt: null }), restarted];
  assert.deepEqual(limitChatsToContinue(snapshotOf(sessions)).map((session) => session.id), ["off"]);
  assert.deepEqual(limitChatsToContinue(snapshotOf(sessions, false)).map((session) => session.id), ["on", "off"]);
  const title = (id: string) => `Generated ${id}`;
  assert.deepEqual(describeContinueAll({ changed: ["on", "off"], skipped: [{ sessionId: "manual", reason: "Generated reason." }] }, title),
    { notice: "2 chats continue when the limit resets.", skipped: "Generated manual: Generated reason." });
  assert.deepEqual(describeContinueAll({ changed: ["on"], skipped: [] }, title), { notice: "1 chat continues when the limit resets.", skipped: "" });
  assert.deepEqual(describeContinueAll({ changed: [], skipped: [] }, title), { notice: "Every chat a usage limit stopped already continues at its reset.", skipped: "" });
});

test("the stopped turn offers Continue automatically at the reset time, on or off, and continue all when other chats wait", () => {
  const on = notice(limited("a"), snapshotOf([limited("a")]));
  assert.match(on, /data-interruption="limit"/); assert.match(on, /Stopped at the usage limit/);
  assert.match(on, /<input type="checkbox" role="switch" checked=""\/>Continue automatically at <time dateTime="2099-01-02T15:30:00.000Z">/);
  assert.match(on, />Continue now</); assert.doesNotMatch(on, /Continue all at reset/);
  const sessions = [limited("a", { automatic: false }), limited("b"), limited("c")];
  const off = notice(sessions[0]!, snapshotOf(sessions, false));
  assert.match(off, /<input type="checkbox" role="switch"\/>Continue automatically at/);
  assert.match(off, /Continue all at reset \(3\)/);
  const manual = notice(limited("a", { resumeAt: null }), snapshotOf([limited("a", { resumeAt: null })]));
  assert.doesNotMatch(manual, /role="switch"/); assert.match(manual, /class="fine-print"/);
  const plain = notice(restarted, snapshotOf([restarted, limited("b", { automatic: false })]));
  assert.match(plain, /Interrupted when Moguri stopped/); assert.doesNotMatch(plain, /role="switch"|Continue all at reset|Continue now/);
});
