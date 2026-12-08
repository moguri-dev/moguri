import assert from "node:assert/strict";
import { join } from "node:path";
import test from "node:test";
import { PROTOCOL_VERSION, type Connection } from "@moguri-dev/sdk";
import { startService } from "@moguri-dev/sdk/testing";
import { restartOutdatedService, runningServiceVersion } from "../apps/desktop/src/service-version.ts";
import { setupFixture } from "./fixture.ts";

const connection = (pid: number): Connection => ({
  protocolVersion: PROTOCOL_VERSION, pid, token: "generated-service-version-token", baseUrl: "http://127.0.0.1:12345", wsUrl: "ws://127.0.0.1:12345/v1/events",
});

test("only a service from an older app build is restarted, using its exact connection", async () => {
  const original = connection(1), replacement = connection(2);
  for (const [running, app, restarts] of [["0.32.4", "0.32.5", true], ["0.32.5-beta.1", "0.32.5", true], ["0.32.5", "0.32.5", false],
    ["0.33.0", "0.32.5", false], ["generated-unknown", "0.32.5", false]] as const) {
    const expected: Connection[] = [];
    const result = await restartOutdatedService(original, app, async (value) => { expected.push(value); return replacement; }, async () => running);
    assert.deepEqual(expected, restarts ? [original] : [], `${running} to ${app}`);
    assert.equal(result, restarts ? replacement : original);
  }
});

test("an unreadable version keeps the connected service and a failed restart is reported", async () => {
  const original = connection(1);
  assert.equal(await restartOutdatedService(original, "0.32.5", async () => { throw new Error("No restart expected."); },
    async () => { throw new Error("Generated status failure."); }), original);
  await assert.rejects(() => restartOutdatedService(original, "0.32.5", async () => { throw new Error("Generated restart failure."); }, async () => "0.32.4"), /Generated restart failure/);
});

test("the running service reports the version it started with", async () => {
  const fixture = await setupFixture(); await fixture.service.close();
  const service = await startService({ stateDir: join(fixture.directory, "state"), provider: fixture.provider, retentionKey: fixture.retentionKey,
    updates: { version: "0.30.0-alpha.1", arch: "arm64", fetch: async () => { throw new Error("No update request is expected."); } } });
  try { assert.equal(await runningServiceVersion(service.connection), "0.30.0-alpha.1"); }
  finally { await service.close(); await fixture.close(); }
});
