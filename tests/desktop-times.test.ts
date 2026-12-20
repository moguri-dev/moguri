import assert from "node:assert/strict";
import test from "node:test";
import type { Snapshot } from "@moguri-dev/sdk";
import { clockTime, dayTime, followClock, twelveHour } from "../apps/desktop/src/times.tsx";

const snapshot = (clock?: "12h" | "24h") => ({ settings: { values: { interactions: clock ? { clock } : {} } } }) as unknown as Snapshot;
test("desktop times follow the profile's clock and start on 12 hours", () => {
  const afternoon = new Date(2025, 11, 18, 15, 5);
  followClock(null); assert.equal(clockTime(afternoon), "3:05 PM"); assert.equal(twelveHour(), true);
  followClock(snapshot("24h")); assert.equal(clockTime(afternoon), "15:05"); assert.match(dayTime(afternoon), /^Thu 18 Dec (2025 )?15:05$/); assert.equal(twelveHour(), false);
  followClock(snapshot()); assert.match(dayTime(afternoon), /^Thu 18 Dec (2025 )?3:05 PM$/);
  assert.equal(clockTime("not a time"), "");
});
