import assert from "node:assert/strict";
import test from "node:test";
import { mediaBlob, workspaceMediaPath } from "../apps/desktop/src/workspace-media.ts";

test("only images and videos inside the workspace are shown inline", () => {
  assert.deepEqual(workspaceMediaPath("artifacts/demo.mp4"), { path: "artifacts/demo.mp4", kind: "video" });
  assert.deepEqual(workspaceMediaPath("./docs/generated%20shot.PNG?raw=1"), { path: "docs/generated shot.PNG", kind: "image" });
  for (const refused of [undefined, "", "https://example.com/generated.png", "data:image/png;base64,AAAA", "file:///generated/shot.png", "/generated/shot.png",
    "../outside.png", "docs/../../outside.png", "docs\\..\\outside.png", "notes/generated.txt", "%E0%A4%A.png"]) assert.equal(workspaceMediaPath(refused), null, String(refused));
});

test("base64 media becomes a typed blob", async () => {
  const blob = mediaBlob(Buffer.from([1, 2, 3, 255]).toString("base64"), "image/png");
  assert.equal(blob.type, "image/png");
  assert.deepEqual([...new Uint8Array(await blob.arrayBuffer())], [1, 2, 3, 255]);
});

test("discovered configuration says what a file is and how it reaches the model", async () => {
  const { describeConfig } = await import("../apps/desktop/src/DiscoveredConfig.tsx");
  const config = { provider: "neutral" as const, kind: "instructions" as const, scope: "repository" as const, path: "/generated/project/AGENTS.md", rank: 0, applied: true };
  assert.equal(describeConfig(config), "Shared instructions in this repository, added to the model's context");
  assert.equal(describeConfig({ ...config, provider: "claude", applied: false, scope: "global" }), "Claude instructions in your home folder, listed for the model, read by its own tool");
  assert.equal(describeConfig({ ...config, provider: "cursor", kind: "mcp", applied: false }), "Cursor mcp servers in this repository");
});
