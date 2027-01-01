import assert from "node:assert/strict";
import test from "node:test";
import type { Idea, Project } from "@moguri-dev/sdk";
import { mentionedProjects, projectMention, shownIdeas } from "../apps/desktop/src/ideas.ts";

const idea = (id: string, status: Idea["status"], text: string, projectId: string | null = null): Idea =>
  ({ version: 1, id, revision: 0, profileId: "generated", text, projectId, status, sessionId: status === "started" ? "chat" : null, createdAt: `2026-01-02T10:00:0${id}.000Z`, updatedAt: `2026-01-02T10:00:0${id}.000Z` });
const projects = [{ id: "a", name: "generated-api" }, { id: "b", name: "Generated app" }] as unknown as Project[];

test("ideas read like a chat, oldest first, and are found by text or project", () => {
  const ideas = [idea("2", "open", "Second"), idea("1", "open", "First", "a"), idea("3", "started", "Third"), idea("4", "deleted", "Fourth")], name = (id: string | null) => projects.find((project) => project.id === id)?.name ?? "";
  assert.deepEqual(shownIdeas(ideas, "open", "", name).map((value) => value.text), ["First", "Second"]);
  assert.deepEqual(shownIdeas(ideas, "started", "", name).map((value) => value.text), ["Third"]);
  assert.deepEqual(shownIdeas(ideas, "open", "GENERATED-api", name).map((value) => value.text), ["First"]);
});
test("typing @ offers matching projects, also after an owner, and never inside an address", () => {
  assert.deepEqual(mentionedProjects("Fix @gen", 8, projects)?.projects.map((project) => project.id), ["a", "b"]);
  assert.deepEqual(mentionedProjects("@owner/generated-a later", 18, projects), { from: 0, projects: [projects[0]] });
  assert.equal(mentionedProjects("mail generated@gen", 18, projects), null);
  assert.equal(mentionedProjects("Fix @gen now", 12, projects), null);
  assert.equal(projectMention(projects[0]!), "@generated-api "); assert.equal(projectMention(projects[1]!), null);
});
