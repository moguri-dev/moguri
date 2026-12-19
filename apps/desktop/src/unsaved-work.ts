import type { DraftEditor } from "@moguri-dev/sdk";

/** In-place edits (such as a queued prompt being edited) that closing the window saves before it closes (D51). */
export interface UnsavedWork { dirty(): boolean; save(): Promise<void> }
const pending = new Set<UnsavedWork>();
export const registerUnsavedWork = (work: UnsavedWork) => { pending.add(work); return () => { pending.delete(work); }; };
export const hasUnsavedWork = () => [...pending].some((work) => work.dirty());
export const saveUnsavedWork = () => Promise.all([...pending].filter((work) => work.dirty()).map((work) => work.save())).then(() => undefined);

type Draft = Pick<DraftEditor, "getState" | "subscribe" | "ready" | "flush">;
/** An attachment still waiting for the user's review isn't part of the message yet, so closing neither waits for it nor keeps it. */
export const draftUnsaved = (editor: Draft) => {
  const { dirty, saving, pendingAttachments } = editor.getState();
  return dirty || saving || pendingAttachments.some(({ status }) => status !== "review");
};
/** Saves a draft with every attachment that can still finish without the user. */
export async function saveDraft(editor: Draft): Promise<void> {
  let stop = () => {};
  const onlyReviews = new Promise<void>((resolve) => {
    const check = () => { const { pendingAttachments } = editor.getState(); if (pendingAttachments.length && pendingAttachments.every(({ status }) => status === "review")) resolve(); };
    stop = editor.subscribe(check); check();
  });
  try { await Promise.race([editor.ready(), onlyReviews]); } finally { stop(); }
  await editor.flush();
}
