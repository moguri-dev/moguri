import assert from "node:assert/strict";
import test from "node:test";
import { EXPERIMENTS } from "../apps/desktop/src/experiments.ts";
import { checksLabel, wrongProjectDraft } from "../apps/desktop/src/single-chat-text.ts";

test("a pull request's CI is said in words, and an unread or partly read result never counts as passed", () => {
  const checks = (total: number, failed = 0, running = 0, truncated = false) => checksLabel({ checks: { total, failed, running, truncated } });
  assert.deepEqual([checksLabel({}), checks(0), checks(4, 1, 2), checks(4, 0, 2), checks(4, 0, 0, true), checks(4)], ["CI", "No CI checks", "CI: 1 failed", "CI: 2 running", "CI: partly read", "CI passed"]);
});

test("Wrong project prepares a sentence for the user to finish and keeps a draft that was there", () => {
  assert.equal(wrongProjectDraft("Generated task", " \n"), '"Generated task" is in the wrong project. It belongs in ');
  assert.equal(wrongProjectDraft("Generated task", "Unsent words\n"), 'Unsent words\n\n"Generated task" is in the wrong project. It belongs in ');
});

test("the single chat switch is a service setting and says what turning it on allows", () => {
  const experiment = EXPERIMENTS.find((entry) => entry.id === "single-chat")!;
  assert.equal(experiment.serviceSetting, "singleChat");
  assert.match(experiment.description, /without asking you first/);
});
