import assert from "node:assert/strict";
import test from "node:test";
import type { MoguriSdk, UpdateStatus } from "@moguri-dev/sdk";
import { newestUpdate } from "../apps/desktop/src/newest-update.ts";

const status = (state: string, version: string | null, running = false) => ({ operation: { id: `generated-${version}`, status: state, diagnostic: state === "failed" ? "Generated failure." : null,
  release: version ? { manifest: { version } } : null }, ...(running ? { progress: { phase: "checking" } } : {}) }) as unknown as UpdateStatus;
const sdk = (answers: UpdateStatus[], check: () => Promise<unknown> = async () => ({})) => ({ application: { updates: { check, status: async () => ({ update: answers.length > 1 ? answers.shift()! : answers[0]! }) } } }) as unknown as MoguriSdk;

test("installing first waits for a check, and installs the waiting download when nothing newer is out", async () => {
  const result = await newestUpdate(sdk([status("checking", null, true), status("ready", "2.0.0", true), status("ready", "2.0.0")]), "2.0.0", 1);
  assert.deepEqual([result.kind, result.kind === "install" && result.id], ["install", "generated-2.0.0"]);
});

test("a version that came out since is offered instead, as soon as it starts downloading", async () => {
  for (const state of ["downloading", "ready"]) {
    const result = await newestUpdate(sdk([status("checking", null, true), status(state, "5.0.0", state === "downloading")]), "2.0.0", 1);
    assert.deepEqual([result.kind, result.kind === "newer" && result.version], ["newer", "5.0.0"]);
  }
});

test("a check that cannot run still installs the verified download, and a lost download says so", async (t) => {
  const warned = t.mock.method(console, "warn", () => {}), refused = async () => { throw new Error("Generated busy."); };
  assert.equal((await newestUpdate(sdk([status("ready", "2.0.0")], refused), "2.0.0", 1)).kind, "install"); assert.equal(warned.mock.callCount(), 1);
  await assert.rejects(newestUpdate(sdk([status("failed", null)]), "2.0.0", 1), /Generated failure/);
});
