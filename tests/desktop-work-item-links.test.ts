import assert from "node:assert/strict";
import test from "node:test";
import { promptWorkItemLinks, workItemLinkDecision } from "../apps/desktop/src/work-item-links.ts";

const issue = "https://github.com/generated-owner/generated-repo/issues/42";
const other = "https://linear.app/generated-team/issue/GEN-7";

test("work item links are found once each and do not swallow trailing punctuation", () => {
  assert.deepEqual(promptWorkItemLinks(`see ${issue}, then ${issue}. Also ${other}`), [issue, other]);
  assert.deepEqual(promptWorkItemLinks("https://github.com/generated-owner/generated-repo/pull/3"), []);
  assert.deepEqual(promptWorkItemLinks(`${issue}/comments`), []);
});

test("one item named with a work verb links on its own, anything ambiguous asks first", () => {
  assert.deepEqual(workItemLinkDecision(`work on ${issue}`, null), { kind: "link", url: issue });
  assert.deepEqual(workItemLinkDecision(`Fix ${issue} please`, null), { kind: "link", url: issue });
  assert.deepEqual(workItemLinkDecision(`compare with ${issue}`, null), { kind: "ask", urls: [issue] });
  assert.deepEqual(workItemLinkDecision(`work on ${issue} and ${other}`, null), { kind: "ask", urls: [issue, other] });
  assert.deepEqual(workItemLinkDecision(`work on ${other}`, issue), { kind: "ask", urls: [other] });
  assert.deepEqual(workItemLinkDecision(`work on ${issue}`, null, "generated-card"), { kind: "ask", urls: [issue] });
  assert.deepEqual(workItemLinkDecision(`keep going on ${issue}`, issue), { kind: "none" });
  assert.deepEqual(workItemLinkDecision("no links here", null), { kind: "none" });
});
