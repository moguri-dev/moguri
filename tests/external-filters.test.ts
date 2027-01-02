import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ExternalSession, Snapshot, MoguriSdk } from "@moguri-dev/sdk";
import { ExternalSessionsGroup } from "../apps/desktop/src/ExternalSessions.tsx";
import { ALL_EXTERNAL_FILTER, DEFAULT_EXTERNAL_FILTER, externalFilterChanged, filterExternalSessions, type ExternalFilter } from "../apps/desktop/src/external-filters.ts";

const now = Date.parse("2026-01-10T12:00:00.000Z"), ago = (hours: number) => new Date(now - hours * 3_600_000).toISOString();
const session = (id: string, state: ExternalSession["state"], hours: number, patch: Partial<ExternalSession> = {}): ExternalSession => ({ id, agent: "claude-code", nativeId: null, shortId: null, cwd: `/generated/${id}`, name: null, state,
  waitingFor: null, background: false, source: { listed: true, hooked: false }, projectId: null, startedAt: ago(hours + 1), firstSeenAt: ago(hours + 1), lastSeenAt: ago(0), lastActivityAt: ago(hours), summary: null,
  transcriptPath: null, notes: [], adoptedSessionId: null, revision: 1, ...patch });
const sessions = [session("zeta", "idle", 2), session("busy", "working", 30), session("ask", "waiting", 0.5), session("done", "done", 0.2, { name: "Generated parser" }), session("failed", "failed", 200), session("stopped", "stopped", 3)];
const ids = (filter: Partial<ExternalFilter>, asking: string[] = []) => filterExternalSessions(sessions, { ...DEFAULT_EXTERNAL_FILTER, ...filter }, new Set(asking), now).map(({ id }) => id);

test("only working, waiting and idle external sessions are listed by default, and a finished one with an open request", () => {
  assert.deepEqual(ids({}), ["ask", "busy", "zeta"]);
  assert.deepEqual(ids({}, ["stopped"]).sort(), ["ask", "busy", "stopped", "zeta"]);
  assert.equal(ids({ statuses: [] }).length, sessions.length); assert.deepEqual(ids({ statuses: ["failed"] }), ["failed"]);
  assert.deepEqual([externalFilterChanged(DEFAULT_EXTERNAL_FILTER), externalFilterChanged(ALL_EXTERNAL_FILTER), externalFilterChanged({ ...DEFAULT_EXTERNAL_FILTER, statuses: ["idle", "waiting", "working"] })], [false, true, false]);
});

test("external sessions are searched, filtered by provider and last update, and ordered", () => {
  const all = { statuses: [] };
  assert.deepEqual(ids({ ...all, search: "parser" }), ["done"]); assert.deepEqual(ids({ ...all, search: "zeta claude" }), ["zeta"]); assert.deepEqual(ids({ ...all, search: "missing" }), []);
  assert.equal(ids({ ...all, providers: ["claude-code"] }).length, sessions.length); assert.deepEqual(ids({ ...all, providers: ["generated-other" as never] }), []);
  assert.deepEqual(ids({ ...all, updated: "hour" }).sort(), ["ask", "done"]); assert.deepEqual(ids({ ...all, updated: "day" }).length, 4); assert.ok(!ids({ ...all, updated: "week" }).includes("failed"));
  assert.deepEqual(ids({ ...all, order: "newest" }), ["done", "ask", "zeta", "stopped", "busy", "failed"]); assert.deepEqual(ids({ ...all, order: "oldest" }), ["failed", "busy", "stopped", "zeta", "ask", "done"]);
  assert.deepEqual(ids({ ...all, order: "name" }), ["ask", "busy", "failed", "done", "stopped", "zeta"]);
});

test("the group says how many sessions the default filter hides", () => {
  const render = (values: ExternalSession[]) => renderToStaticMarkup(createElement(ExternalSessionsGroup, { sdk: {} as MoguriSdk, selectedId: null, open: () => {}, snapshot: { projects: [], settings: { values: { externalSessions: { enabled: true } } },
    external: { sessions: values, approvals: [], actions: [], hooks: null, watch: null } } as unknown as Snapshot }));
  const html = render(sessions);
  assert.match(html, /3 more hidden by search or filters\./); assert.match(html, /aria-label="Filter external sessions"[^>]*aria-pressed="false"/);
  assert.match(render([sessions[3]!]), /No external session matches\..*Show all/); assert.doesNotMatch(render([]), /Filter external sessions/);
});
