import assert from "node:assert/strict";
import { test } from "node:test";
import type { PublicMessage } from "@moguri-dev/sdk";
import { HISTORY_PAGE, recentStart } from "../apps/desktop/src/recent-messages.ts";

const messages = (...roles: PublicMessage["role"][]): PublicMessage[] =>
  roles.map((role, index) => ({ id: `generated-${index}`, turnId: "generated", role, text: "Generated.", timestamp: "2026-01-01T00:00:00.000Z" }));

test("a transcript starts at its newest readable messages and never goes back more than one history page", () => {
  assert.equal(recentStart([], 12), 0);
  assert.equal(recentStart(messages("user", "assistant"), 12), 0);
  assert.equal(recentStart(messages("user", "assistant", "user", "assistant"), 2), 2);
  // Tool calls are not counted: the two newest readable messages are the prompt and the answer around them.
  assert.equal(recentStart(messages("user", "assistant", "user", "tool", "tool", "tool", "assistant"), 2), 2);
  const long = messages(...Array.from({ length: 400 }, () => "assistant" as const));
  assert.equal(recentStart(long, 12), 388);
  assert.equal(recentStart(long, 10_000), 400 - HISTORY_PAGE);
  assert.equal(recentStart(messages(...Array.from({ length: 400 }, () => "tool" as const)), 12), 400 - HISTORY_PAGE);
});
