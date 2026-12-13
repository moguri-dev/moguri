import assert from "node:assert/strict";
import test from "node:test";
import { askMoguriStarters, isAskMoguriSession } from "../apps/desktop/src/ask-moguri.ts";

const root = (path: string) => ({ root: path, device: "1", inode: "2" });

test("an Ask Moguri chat is a project-free chat in the versioned reference copy", () => {
  assert.equal(isAskMoguriSession({ projectId: null, homeRoot: root("/tmp/generated-state/moguri-reference/0.32.6") }), true);
  assert.equal(isAskMoguriSession({ projectId: null, homeRoot: root("C:\\generated\\moguri-reference\\1.0.0\\") }), true);
});

test("ordinary chats are not Ask Moguri chats", () => {
  assert.equal(isAskMoguriSession({ projectId: null, homeRoot: root("/Users/generated-user") }), false);
  assert.equal(isAskMoguriSession({ projectId: null, homeRoot: undefined }), false);
  assert.equal(isAskMoguriSession({ projectId: null, homeRoot: root("/tmp/moguri-reference/0.1/nested") }), false);
  assert.equal(isAskMoguriSession({ projectId: "project-generated", homeRoot: root("/tmp/moguri-reference/0.1") }), false);
});

test("every starter has a unique label and a written prompt", () => {
  const starters = askMoguriStarters.flatMap((group) => group.starters);
  assert.ok(askMoguriStarters.length >= 2);
  assert.equal(new Set(starters.map((starter) => starter.label)).size, starters.length);
  for (const starter of starters) assert.ok(starter.prompt.trim().length > starter.label.length);
});
