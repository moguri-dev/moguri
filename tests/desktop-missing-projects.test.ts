import assert from "node:assert/strict";
import test from "node:test";
import type { MoguriSdk, Snapshot } from "@moguri-dev/sdk";
import { missingProjectIds, readAutoRemoveMissing, removeMissingProject, writeAutoRemoveMissing } from "../apps/desktop/src/missing-projects.ts";
import { updateProgressText, updateSummary } from "../apps/desktop/src/UpdateActions.tsx";

test("missing projects come from every folder check and ignore projects already removed", () => {
  const ids = missingProjectIds([{ missing: ["a", "gone"] }, { missing: ["b"] }, { missing: [] }], [{ id: "a" }, { id: "b" }, { id: "c" }]);
  assert.deepEqual([...ids].sort(), ["a", "b"]);
});

test("automatic removal is off by default and stored per profile", () => {
  const values = new Map<string, string>();
  const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
  assert.equal(readAutoRemoveMissing("default", storage), false);
  writeAutoRemoveMissing("default", true, storage);
  assert.equal(readAutoRemoveMissing("default", storage), true);
  assert.equal(readAutoRemoveMissing("other", storage), false, "another profile keeps its own choice");
});

function generatedSdk(artifacts: number) {
  const calls: unknown[][] = [];
  const sdk = {
    projects: {
      configuration: async () => ({ configuration: { revision: 7 } }),
      remove: async (...args: unknown[]) => { calls.push(args); return {}; },
    },
    artifacts: { projectPreview: async () => ({ preview: { digest: "d".repeat(64), artifacts: Array.from({ length: artifacts }, (_, index) => ({ id: `artifact-${index}` })) } }) },
  } as unknown as MoguriSdk;
  return { sdk, calls };
}
const snapshot = (running: boolean) => ({
  sessions: [{ id: "s1", projectId: "p1", turnId: running ? "t1" : null, status: running ? "running" : "completed" }], jobs: [],
}) as unknown as Snapshot;

test("removing a missing project keeps its documents as profile documents", async () => {
  const { sdk, calls } = generatedSdk(2);
  assert.deepEqual(await removeMissingProject(sdk, snapshot(false), "p1", false), { outcome: "removed" });
  assert.deepEqual(calls, [["p1", true, 7, { action: "retain", expectedDigest: "d".repeat(64) }, {}]]);
  const empty = generatedSdk(0);
  await removeMissingProject(empty.sdk, snapshot(false), "p1", false);
  assert.deepEqual(empty.calls, [["p1", true, 7, undefined, {}]], "no artifact choice is sent when there is nothing to keep");
});

test("automatic removal never stops running work; an explicit removal confirms it", async () => {
  const automatic = generatedSdk(0);
  const skipped = await removeMissingProject(automatic.sdk, snapshot(true), "p1", false);
  assert.equal(skipped.outcome, "skipped");
  assert.equal(automatic.calls.length, 0);
  const explicit = generatedSdk(0);
  await removeMissingProject(explicit.sdk, snapshot(true), "p1", true);
  assert.deepEqual(explicit.calls, [["p1", true, 7, undefined, { confirmRunning: true }]]);
});

test("update summary says when Moguri is current, downloading or ready to install", () => {
  const status = (operation: unknown) => ({ enabled: true, currentVersion: "0.32.2", credential: "missing", installable: true, manager: null, diagnostic: null, operation }) as Parameters<typeof updateSummary>[0];
  const release = (version: string) => ({ manifest: { version } });
  assert.equal(updateSummary(null), "Reading update status…");
  assert.match(updateSummary(status(null)), /Not checked/);
  assert.equal(updateSummary(status({ status: "completed", release: null, diagnostic: null })), "Moguri 0.32.2 is up to date.");
  assert.equal(updateSummary(status({ status: "installed", release: release("0.32.2"), diagnostic: null })), "Moguri 0.32.2 is installed.",
    "an installed update the service couldn't confirm as running never claims Moguri is up to date");
  assert.equal(updateSummary(status({ status: "downloading", release: release("0.33.0"), diagnostic: null })), "Downloading Moguri 0.33.0…");
  assert.equal(updateSummary(status({ status: "ready", release: release("0.33.0"), diagnostic: null })), "Moguri 0.33.0 is downloaded and verified.");
  assert.equal(updateSummary(status({ status: "failed", release: null, diagnostic: "Generated network failure." })), "Generated network failure.");
});

test("update progress shows the percentage, the bytes and what a patch reused", () => {
  const progress = { phase: "patching" as const, version: "0.33.0", receivedBytes: 31 * 1_048_576, totalBytes: 74 * 1_048_576, reusedBytes: 120 * 1_048_576, percent: 41 };
  assert.equal(updateProgressText(progress), "41% · 31 MB of 74 MB · 120 MB reused from this version");
  assert.equal(updateProgressText({ ...progress, phase: "downloading", reusedBytes: 0, receivedBytes: 5 * 1_048_576, percent: 6 }), "6% · 5.0 MB of 74 MB");
  assert.equal(updateProgressText({ ...progress, phase: "checking", totalBytes: 0, receivedBytes: 0, percent: 0 }), "Checking…");
  const status = { enabled: true, currentVersion: "0.32.2", installable: true, manager: null, diagnostic: null, progress,
    operation: { status: "downloading", release: { manifest: { version: "0.33.0" } }, diagnostic: null } } as unknown as Parameters<typeof updateSummary>[0];
  assert.equal(updateSummary(status), "Patching to Moguri 0.33.0…");
});
