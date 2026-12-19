import assert from "node:assert/strict";
import test from "node:test";
import { draftUnsaved, saveDraft } from "../apps/desktop/src/unsaved-work.ts";

type Draft = Parameters<typeof saveDraft>[0];
const draft = (...statuses: ("reading" | "review" | "attaching")[]) => {
  const listeners = new Set<() => void>(), work = Promise.withResolvers<void>(); let flushed = 0;
  let pending = statuses.map((status, index) => ({ id: `generated-${index}`, kind: "session", label: "Generated", status }));
  const editor = { getState: () => ({ dirty: false, saving: false, pendingAttachments: pending }), ready: () => work.promise, flush: async () => { flushed++; },
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; } } as unknown as Draft;
  return { editor, work, listeners, flushes: () => flushed,
    set: (...next: typeof statuses) => { pending = next.map((status, index) => ({ ...pending[index]!, status })); for (const listener of listeners) listener(); } };
};

test("closing doesn't wait for an attachment nobody reviewed, even one that starts asking meanwhile", async () => {
  const asked = draft("review"); assert.equal(draftUnsaved(asked.editor), false);
  await saveDraft(asked.editor); assert.equal(asked.flushes(), 1); assert.equal(asked.listeners.size, 0);
  const reading = draft("reading"); assert.equal(draftUnsaved(reading.editor), true);
  const saved = saveDraft(reading.editor); reading.set("review");
  await saved; assert.equal(reading.flushes(), 1); assert.equal(draftUnsaved(reading.editor), false);
});

test("closing waits for an attachment that is being saved and reports its failure", async () => {
  const mixed = draft("review", "attaching"); let done = false;
  const saved = saveDraft(mixed.editor).then(() => { done = true; });
  await new Promise((resolve) => setImmediate(resolve)); assert.equal(done, false);
  mixed.set("review"); await saved; assert.equal(mixed.flushes(), 1);
  const failing = draft("attaching"), failed = saveDraft(failing.editor);
  failing.work.reject(new Error("Generated failure.")); await assert.rejects(failed, /Generated failure/); assert.equal(failing.flushes(), 0);
});
