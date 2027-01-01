import assert from "node:assert/strict";
import test from "node:test";
import { triggerDraft, triggerSchedule } from "../apps/desktop/src/AutomationTrigger.tsx";

test("a trigger form saves only the filters that are filled in and that its events can use", () => {
  const draft = { ...triggerDraft(), repository: " generated-owner/generated-repo ", branch: " main ", login: "generated-user" };
  assert.deepEqual(triggerSchedule(draft, "UTC"), { kind: "event", source: { type: "github", repository: "generated-owner/generated-repo", events: ["check_failed"], branch: "main" }, maxPerHour: 6, timeZone: "UTC" });
  const review = triggerSchedule({ ...draft, events: ["review_requested", "pr_opened"] }, "UTC").source;
  assert.deepEqual(review.type === "github" && [review.events, review.login], [["pr_opened", "review_requested"], "generated-user"]);
  assert.deepEqual(triggerDraft(triggerSchedule(draft, "UTC")).branch, "main");
});
test("an unfinished trigger says what is missing instead of being saved", () => {
  assert.throws(() => triggerSchedule({ ...triggerDraft(), repository: "generated" }, "UTC"), /owner\/name/);
  assert.throws(() => triggerSchedule({ ...triggerDraft(), repository: "a/b", events: [] }, "UTC"), /at least one event/);
  assert.throws(() => triggerSchedule({ ...triggerDraft(), type: "webhook" }, "UTC"), /secret first/);
});
