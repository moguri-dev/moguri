import assert from "node:assert/strict";
import test from "node:test";
import { AudioRequestQueue } from "../apps/desktop/src/audio-requests.ts";

test("overlapping audio permission requests run in order instead of failing, also after a failure", async () => {
  const queue = new AudioRequestQueue(), order: string[] = [], first = Promise.withResolvers<void>();
  const original = queue.run(async () => { order.push("first"); await first.promise; order.push("first done"); return "first"; });
  const failing = queue.run(async () => { order.push("second"); throw new Error("Generated denial."); });
  const last = queue.run(async () => { order.push("third"); return "third"; });
  const rejected = assert.rejects(failing, /Generated denial/);
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(order, ["first"]);
  first.resolve();
  assert.equal(await original, "first"); await rejected; assert.equal(await last, "third");
  assert.deepEqual(order, ["first", "first done", "second", "third"]);
});

test("a late grant from an aborted request is awaited, while a microphone still in use is never taken over", async () => {
  const queue = new AudioRequestQueue();
  let granted = true;
  setTimeout(() => { granted = false; }, 30);
  assert.equal(await queue.released(() => granted), true);
  assert.equal(await queue.released(() => true, 40), false);
});
