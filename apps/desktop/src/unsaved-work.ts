import type { DraftEditor } from "@moguri-dev/sdk";

/** In-place edits (such as a queued prompt being edited) that closing the window saves before it closes (D51). */
export interface UnsavedWork {
  dirty(): boolean; save(): Promise<void>;
  /** A drawing on an attachment: saving it changes a draft or a queued edit, so it is saved before those. */
  attachment?: boolean;
}
const pending = new Set<UnsavedWork>();
export const registerUnsavedWork = (work: UnsavedWork) => { pending.add(work); return () => { pending.delete(work); }; };
export const hasUnsavedWork = () => [...pending].some((work) => work.dirty());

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
/** Stops waiting for a save after a while; the save itself goes on. */
export async function saveWithin(saving: Promise<void>, ms = 10_000): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new Error(`Saving didn't finish within ${ms / 1000} seconds.`)), ms); });
  try { await Promise.race([saving, late]); } finally { clearTimeout(timer); }
}
/** Saves every draft and in-place edit, with drawings on their attachments first. */
export async function saveUnsavedWork(drafts: Iterable<Draft>): Promise<void> {
  const save = (attachment: boolean) => [...pending].filter((work) => Boolean(work.attachment) === attachment && work.dirty()).map((work) => work.save());
  await Promise.all(save(true));
  await Promise.all([...[...drafts].map(saveDraft), ...save(false)]);
}
