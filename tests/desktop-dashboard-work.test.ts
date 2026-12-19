import assert from "node:assert/strict";
import test from "node:test";
import { loadNote } from "../apps/desktop/src/DashboardLoad.tsx";
import { dashboardWork } from "../apps/desktop/src/DashboardWork.tsx";
import type { Session } from "@moguri-dev/sdk";
import { setupFixture } from "./fixture.ts";

test("a part of the dashboard always says when its data may be out of date", () => {
  const now = new Date(2026, 0, 2, 15, 0), loadedAt = new Date(2026, 0, 2, 14, 2).getTime();
  const good = { value: {}, loadedAt, error: null };
  assert.equal(loadNote({ value: undefined, loadedAt: null, error: null }, true, now).text, "Loading…");
  assert.match(loadNote(good, true, now).text, /^Updated .*02/); assert.equal(loadNote(good, true, now).stale, false);
  for (const note of [loadNote({ ...good, error: "Generated failure." }, true, now), loadNote(good, false, now)]) {
    assert.match(note.text, /Showing data from .*02/); assert.equal(note.stale, true);
  }
  assert.equal(loadNote({ value: undefined, loadedAt: null, error: "Generated failure." }, true, now).text, "Couldn't load this.");
  assert.match(loadNote({ ...good, loadedAt: new Date(2025, 11, 30, 14, 2).getTime() }, false, now).text, /30/, "an older day is named");
});

test("sessions that wait for the user and unread failures come first, apart from running work", async () => {
  const f = await setupFixture();
  try {
    const snapshot = structuredClone(f.service.controller.snapshot()), base = { ...snapshot.sessions[0]!, unread: false, messages: [{ id: "generated-message", role: "user", text: "Generated prompt.", timestamp: "2026-01-01T00:00:00Z" }] } as Session;
    const make = (id: string, value: Partial<Session>): Session => ({ ...structuredClone(base), id, ...value });
    snapshot.sessions = [make("read-failure", { status: "failed" }), make("failure", { status: "failed", unread: true }), make("helper", { status: "failed", unread: true, kind: "subagent" }),
      make("running", { status: "running", turnId: "generated-turn" }), make("question", { status: "waiting_input", turnId: "generated-question-turn", pendingQuestionId: "generated-question" }),
      make("lost", { status: "running", turnId: null }), make("held", { status: "idle" }), make("archived", { status: "archived", unread: true }), make("elsewhere", { status: "running", turnId: "generated-other-turn", projectId: "generated-other" })];
    const work = dashboardWork(snapshot, base.projectId!);
    assert.deepEqual(work.attention.map(({ session }) => session.id), ["question", "failure"]);
    assert.deepEqual(work.active.map(({ session, label }) => [session.id, label]), [["lost", "Not confirmed"], ["running", "Session in progress"]]);
    assert.ok(dashboardWork(snapshot, "").active.some(({ session }) => session.id === "elsewhere"));
  } finally { await f.close(); }
});
