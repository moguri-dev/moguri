import assert from "node:assert/strict";
import test from "node:test";
import type { BudgetEntry, Snapshot, WorkspaceDashboard } from "@moguri-dev/sdk";
import { pointDelta, relativeDelta } from "../apps/desktop/src/DashboardCharts.tsx";
import { cacheRatio, previousRange, sessionCostRows } from "../apps/desktop/src/DashboardInsights.tsx";

const entry = (id: string, overrides: Partial<BudgetEntry>): BudgetEntry => ({
  id, sessionId: "s1", ownerSessionId: null, projectId: "p1", folderId: null, turnId: "t1", modelId: "generated-model", providerId: null, apiModelId: null,
  role: "solver", env: "Local", createdAt: "2026-03-05T10:00:00.000Z", imported: false, status: "settled", inputEstimate: null, outputLimit: null,
  reservedTokens: null, reportedTokens: 10, reservedUsdMicros: null, estimatedUsdMicros: 1_000_000, rate: null, requestMs: 10, outcome: "stop", diagnostic: null,
  timeBasis: "model-start", ...overrides,
} as BudgetEntry);

test("the previous range is the equal-length UTC window just before the current one", () => {
  assert.deepEqual(previousRange({ from: "2026-03-01", to: "2026-03-07" }), { kind: "custom", from: "2026-02-22", to: "2026-02-28" });
  assert.deepEqual(previousRange({ from: "2026-01-01", to: "2026-01-01" }), { kind: "custom", from: "2025-12-31", to: "2025-12-31" });
  assert.equal(previousRange({ from: null, to: null }), null, "all-time windows have no baseline");
  assert.equal(previousRange({ from: "2026-03-07", to: "2026-03-01" }), null);
});

test("deltas never turn a missing or zero baseline into a zero change", () => {
  assert.equal(relativeDelta(5, null), null);
  assert.equal(relativeDelta(5, 0), null);
  assert.deepEqual(relativeDelta(15, 10), { text: "+50%", direction: "up" });
  assert.deepEqual(relativeDelta(10, 10), { text: "+0.0%", direction: "flat" });
  assert.equal(pointDelta(null, 0.2), null);
  assert.deepEqual(pointDelta(0.1, 0.25), { text: "-15.0 pts", direction: "down" });
});

test("session costs sum known estimates in the window, count unpriced calls and skip unverified times", () => {
  const snapshot = {
    sessions: [{ id: "s1", title: "Generated session" }],
    budgetEntries: [
      entry("a", {}), entry("b", { estimatedUsdMicros: null }), entry("c", { ownerSessionId: "s1", sessionId: "child", estimatedUsdMicros: 500_000 }),
      entry("d", { createdAt: "2026-02-01T00:00:00.000Z" }), entry("e", { timeBasis: "unknown" }), entry("f", { imported: true, timeBasis: "admission" }),
      entry("g", { projectId: "p2", sessionId: "s2" }),
    ],
  } as unknown as Snapshot;
  const { rows, unpriced } = sessionCostRows(snapshot, { from: "2026-03-01", to: "2026-03-07" }, "p1");
  assert.equal(rows.length, 1);
  assert.equal(rows[0]!.name, "Generated session");
  assert.equal(rows[0]!.value, 1.5);
  assert.equal(unpriced, 1);
  assert.match(rows[0]!.note ?? "", /1 unpriced/);
  assert.equal(sessionCostRows(snapshot, { from: "2026-03-01", to: "2026-03-07" }, "").rows.find((row) => row.id === "s2")?.name, "Deleted session");
});

test("cache hit ratio is unknown, not zero, without reported input or cache detail", () => {
  const totals = (knownInputTokens: number, knownCacheReadTokens: number, unknownCacheReadCalls = 0) =>
    ({ calls: 2, knownInputTokens, knownCacheReadTokens, unknownCacheReadCalls }) as WorkspaceDashboard["totals"];
  assert.equal(cacheRatio(totals(0, 0)), null);
  assert.equal(cacheRatio(totals(200, 0, 2)), null, "no call reported cache detail");
  assert.equal(cacheRatio(totals(200, 50)), 0.25);
  assert.equal(cacheRatio(totals(200, 50, 1)), 0.25, "partial detail keeps the known ratio");
});
