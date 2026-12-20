import assert from "node:assert/strict";
import test from "node:test";
import { draftUnsaved, registerUnsavedWork, saveDraft, saveUnsavedWork, saveWithin } from "../apps/desktop/src/unsaved-work.ts";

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

test("a drawing is saved before the draft and the queued edit that receive it, even when only the drawing made them unsaved", async () => {
  const order: string[] = [], drawing = Promise.withResolvers<void>(), message = draft(); let edited = false;
  message.work.resolve(); Object.assign(message.editor, { flush: async () => { order.push("draft"); } });
  const stop = [registerUnsavedWork({ dirty: () => edited, save: async () => { order.push("queued edit"); } }),
    registerUnsavedWork({ attachment: true, dirty: () => !edited, save: async () => { await drawing.promise; edited = true; order.push("drawing"); } })];
  try {
    const saved = saveUnsavedWork([message.editor]);
    await new Promise((resolve) => setImmediate(resolve)); assert.deepEqual(order, []);
    drawing.resolve(); await saved;
    assert.equal(order[0], "drawing"); assert.deepEqual(order.slice(1).sort(), ["draft", "queued edit"]);
  } finally { for (const remove of stop) remove(); }
});

test("a save that stalls stops being waited for, while one that ends in time keeps its own result", async () => {
  await assert.rejects(saveWithin(new Promise(() => {}), 20), /didn't finish within 0\.02 seconds/);
  await saveWithin(Promise.resolve(), 20);
  await assert.rejects(saveWithin(Promise.reject(new Error("Generated failure.")), 20), /Generated failure/);
});
