import assert from "node:assert/strict";
import test from "node:test";
import type { WorkspaceDashboard } from "@moguri-dev/sdk";
import { pointDelta, relativeDelta } from "../apps/desktop/src/DashboardCharts.tsx";
import { cacheRatio, previousRange } from "../apps/desktop/src/DashboardInsights.tsx";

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

test("cache hit ratio is unknown, not zero, without reported input or cache detail", () => {
  const totals = (knownInputTokens: number, knownCacheReadTokens: number, unknownCacheReadCalls = 0) =>
    ({ calls: 2, knownInputTokens, knownCacheReadTokens, unknownCacheReadCalls }) as WorkspaceDashboard["totals"];
  assert.equal(cacheRatio(totals(0, 0)), null);
  assert.equal(cacheRatio(totals(200, 0, 2)), null, "no call reported cache detail");
  assert.equal(cacheRatio(totals(200, 50)), 0.25);
  assert.equal(cacheRatio(totals(200, 50, 1)), 0.25, "partial detail keeps the known ratio");
});
