import assert from "node:assert/strict";
import test from "node:test";
import { execFileSync } from "node:child_process";
import { compare, plan } from "../scripts/release-watch.mjs";

test("the release watcher ships unreleased main commits once, resuming a merged bump before cutting a new patch", () => {
  assert.deepEqual(plan({ mainVersion: "0.32.0", latestTag: "v0.32.0", tipTagged: false, commitsSinceTag: 2 }), { action: "release", version: "patch", resume: false });
  assert.deepEqual(plan({ mainVersion: "0.32.1", latestTag: "v0.32.0", tipTagged: false, commitsSinceTag: 1 }), { action: "release", version: "0.32.1", resume: true });
  assert.deepEqual(plan({ mainVersion: "0.32.1", latestTag: "v0.32.1", tipTagged: true, commitsSinceTag: 0 }), { action: "none" });
  assert.deepEqual(plan({ mainVersion: "0.32.0-beta.3", latestTag: "v0.32.0-beta.3", tipTagged: false, commitsSinceTag: 4 }), { action: "release", version: "patch", resume: false });
  assert.ok(compare("v0.32.0", "v0.32.0-beta.3") > 0); assert.ok(compare("v0.32.10", "v0.32.9") > 0); assert.ok(compare("v0.32.0-beta.10", "v0.32.0-beta.9") > 0);
});

test("release.sh keywords resolve the next version, and a prerelease's patch step releases it as stable", () => {
  const next = (kind: string, current: string) => execFileSync(process.execPath, ["scripts/release/version-policy.mjs", "next", kind, current], { encoding: "utf8" }).trim();
  assert.equal(next("patch", "0.32.0-beta.3"), "0.32.0");
  assert.equal(next("patch", "0.32.0"), "0.32.1");
  assert.equal(next("minor", "0.32.4"), "0.33.0");
  assert.equal(next("major", "0.32.4"), "1.0.0");
  assert.throws(() => next("build", "0.32.4"), /next major\|minor\|patch/);
});
