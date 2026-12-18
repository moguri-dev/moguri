import assert from "node:assert/strict";
import test from "node:test";
import { planHosted } from "../scripts/release/hosted.mjs";

test("a hosted release ships each merge once: release an untagged version, resume an unpublished tag, bump after a published one", () => {
  assert.deepEqual(planHosted({ version: "0.33.3", previousVersion: "0.33.2", tagCommit: null, published: false }), { action: "release", version: "0.33.3" });
  assert.deepEqual(planHosted({ version: "0.33.3", previousVersion: "0.33.3", tagCommit: null, published: false }), { action: "release", version: "0.33.3" });
  assert.deepEqual(planHosted({ version: "0.33.3", previousVersion: "0.33.2", tagCommit: "a".repeat(40), published: false }), { action: "resume", version: "0.33.3" });
  assert.deepEqual(planHosted({ version: "0.33.3", previousVersion: "0.33.3", tagCommit: "a".repeat(40), published: true }), { action: "bump", version: "0.33.4" });
  assert.deepEqual(planHosted({ version: "0.33.3", previousVersion: "0.33.2", tagCommit: "a".repeat(40), published: true }), { action: "none", version: "0.33.3" });
  assert.deepEqual(planHosted({ version: "0.34.0-beta.1", previousVersion: "0.34.0-beta.1", tagCommit: "a".repeat(40), published: true }), { action: "bump", version: "0.34.0" });
});

