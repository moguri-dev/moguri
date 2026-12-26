import assert from "node:assert/strict";
import test from "node:test";
import type { ArtifactFile, ArtifactLibrary } from "@moguri-dev/sdk";
import { bridgeMessage, missingFile, missingFolders, missingMessage, sessionFiles } from "../apps/desktop/src/artifact-problems.ts";

const file = (path: string, sessionId: string | null): ArtifactFile =>
  ({ path, relativePath: path.split("/").slice(-2).join("/"), root: "/generated/project", kind: "installer", bytes: 3, modifiedAt: "2026-01-02T00:00:00.000Z", sessionId, origin: "output" });
const library = (projectId: string | null, files: ArtifactFile[], roots: ArtifactLibrary["roots"]): ArtifactLibrary =>
  ({ projectId, files, roots, truncated: false, scannedAt: "2026-01-03T00:00:00.000Z" });

test("missing folders become one row each, with their project and chat, and scanned folders none", () => {
  const gone = { path: "/generated/worktrees/feature", sessionId: "chat-a", status: "missing" as const, diagnostic: "Generated service diagnostic." };
  const rows = missingFolders([
    library("project-a", [], [{ path: "/generated/project", sessionId: null, status: "scanned", diagnostic: null }, gone]),
    library("project-b", [], [gone]),
  ]);
  assert.deepEqual(rows, [{ key: "missing:/generated/worktrees/feature", kind: "folder", name: "feature", path: "/generated/worktrees/feature", projectId: "project-a", sessionId: "chat-a" }]);
  assert.equal(missingMessage("folder"), "This folder no longer exists. It was moved or deleted outside Moguri, so nothing was listed from it.");
});

test("a missing file is its own row and reads as a sentence", () => {
  assert.deepEqual(missingFile(file("/generated/project/dist/Generated.dmg", "chat-a"), "project-a"),
    { key: "missing:/generated/project/dist/Generated.dmg", kind: "file", name: "Generated.dmg", path: "/generated/project/dist/Generated.dmg", projectId: "project-a", sessionId: "chat-a" });
  assert.equal(missingFile(file("C:\\generated\\dist\\Generated.exe", "chat-a"), null).name, "Generated.exe");
  assert.equal(missingMessage("file"), "This file no longer exists. It was moved or deleted outside Moguri.");
});

test("only files of chats that still exist are listed", () => {
  const kept = file("/generated/project/dist/Kept.dmg", "chat-a");
  const value = library("project-a", [kept, file("/generated/project/dist/Deleted.dmg", "chat-deleted"), file("/generated/project/dist/Unlinked.dmg", null)], []);
  assert.deepEqual(sessionFiles(value, new Set(["chat-a"])), [kept]);
  assert.deepEqual(sessionFiles(value, new Set()), []);
});

test("a bridge failure shows its sentence, never Electron's wrapper or an empty message", () => {
  assert.equal(bridgeMessage(new Error("Error invoking remote method 'moguri:reveal-artifact': Error: The original profile changed or disconnected. Nothing was shown."), "Generated fallback."),
    "The original profile changed or disconnected. Nothing was shown.");
  assert.equal(bridgeMessage(new Error("Error invoking remote method 'moguri:trash-artifacts': TypeError: Generated failure."), "Generated fallback."), "Generated failure.");
  assert.equal(bridgeMessage(new Error("Choose an existing project in this profile."), "Generated fallback."), "Choose an existing project in this profile.");
  assert.equal(bridgeMessage(new Error(""), "Generated fallback."), "Generated fallback.");
  assert.equal(bridgeMessage("generated string", "Generated fallback."), "Generated fallback.");
});
