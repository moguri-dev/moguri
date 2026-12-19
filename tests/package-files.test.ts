import assert from "node:assert/strict";
import test from "node:test";
import { PACKAGE_IGNORE } from "../scripts/package-files.mjs";

const packaged = (path: string) => !PACKAGE_IGNORE.some((pattern) => pattern.test(path));

test("the packaged app takes only its own files from the repository root", () => {
  for (const path of ["/", "/package.json", "/LICENSE.md", "/dist", "/dist/cli.mjs", "/node_modules", "/node_modules/@moguri-dev/sdk/dist/service.mjs", "/node_modules/generated/docs/README.md"]) assert.ok(packaged(path), path);
  for (const path of ["/worker-image", "/worker-image/worker.oci.tar", "/package.json.orig", "/package-lock.json", "/dist-old/app.js", "/docs", "/tests", "/.npmrc", "/.git", "/release",
    "/dist/moguri-reference/VERSION", "/node_modules/@moguri-dev/sdk/dist/source/index.ts"]) assert.ok(!packaged(path), path);
});
