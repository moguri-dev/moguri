import { useEffect, useState, type RefObject } from "react";
import { attentionSnoozed, compareAttentionTriage, scheduleLocalTime, type Attention, type AttentionTriage, type DraftEditor, type MoguriSdk, type ScheduledPrompt, type Session, type Snapshot } from "@moguri-dev/sdk";

type Sources = Pick<Snapshot, "githubOperations" | "myWorkRefreshes">;
/** The next unread entry in skimming order, starting over at the top once the end is reached. Null when everything else is read. */
export function nextUnread(unread: readonly Attention[], current: Attention, sources: Sources, direction: 1 | -1 = 1): Attention | null {
  const compare = compareAttentionTriage(sources), others = unread.filter((entry) => entry.id !== current.id && !(entry.reason === "script-review" && current.reason === "script-review" && entry.sessionId === current.sessionId)).sort(compare);
  return (direction === 1 ? others.find((entry) => compare(current, entry) < 0) : others.findLast((entry) => compare(current, entry) > 0)) ?? others.at(direction === 1 ? 0 : -1) ?? null;
}
/** Script reviews of one chat share a row and are read, snoozed and deleted together. */
export const attentionGroup = (entries: readonly Attention[], entry: Attention): Attention[] => entry.reason !== "script-review" ? [entry] :
  entries.filter((other) => other.reason === "script-review" && other.sessionId === entry.sessionId);
export const attentionRows = (entries: readonly Attention[]): Attention[] => entries.filter((entry, index) => entry.reason !== "script-review" ||
  entries.findIndex((other) => other.reason === "script-review" && other.sessionId === entry.sessionId) === index);
export const unreadAttention = (snapshot: Snapshot, now = Date.now()): boolean =>
  snapshot.attention.some((entry) => entry.active && !entry.acknowledged && !attentionSnoozed(entry, now));
/** Opening a chat reads what it shows. CI, GitHub work, ready pull requests and ended reviews are read in the Inbox, and a snoozed entry waits for its time. */
export const readByOpeningChat = (entry: Attention): boolean => !entry.deleted && !entry.acknowledged && !attentionSnoozed(entry) && !["ci", "my-work", "pr-ready", "review-run"].includes(entry.reason);
export const triageIcons: Record<AttentionTriage, string> = {
  question: "Question", approval: "Hand", "possible-question": "Comment", failure: "Attention", "pr-ready": "PRMerged", review: "ReadOnly", update: "Waiting",
};
/** The value of a `datetime-local` field for a local time. */
export function localInput(value: Date): string {
  const two = (part: number) => String(part).padStart(2, "0");
  return `${value.getFullYear()}-${two(value.getMonth() + 1)}-${two(value.getDate())}T${two(value.getHours())}:${two(value.getMinutes())}`;
}
export function sendLaterChoices(now: Date): { id: string; label: string; until: string }[] {
  const morning = (days: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, 9);
  const choices = [
    { id: "1h", label: "In 1 hour", until: new Date(now.getTime() + 3_600_000) }, { id: "6h", label: "In 6 hours", until: new Date(now.getTime() + 6 * 3_600_000) },
    { id: "tomorrow", label: "Tomorrow", until: morning(1) }, { id: "next-week", label: "Next week", until: morning((8 - now.getDay()) % 7 || 7) },
  ];
  // On a Sunday, next week starts tomorrow.
  return choices.filter((choice, index) => choices.findIndex((other) => other.until.getTime() === choice.until.getTime()) === index).map((choice) => ({ ...choice, until: choice.until.toISOString() }));
}
const written = (draft: { text: string; attachments: readonly unknown[] }): boolean => Boolean(draft.text.trim() || draft.attachments.length);
/** Chats with unsent text, last changed first. Side chats keep theirs beside their parent, and a subagent has no user draft. */
export const unsentDrafts = (snapshot: Snapshot): Session[] => snapshot.sessions
  .filter((session) => session.status !== "archived" && (session.kind === "agent" || session.kind === "metachat") && written(session.draft))
  .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id));
/** Prompts that wait for their time, or that stopped waiting and need the user. */
export const waitingPrompts = (snapshot: Snapshot): ScheduledPrompt[] => snapshot.scheduledPrompts
  .filter((prompt) => ["scheduled", "blocked", "queued"].includes(prompt.status)).sort((a, b) => a.dueAt.localeCompare(b.dueAt) || a.id.localeCompare(b.id));
/** Hands the chat's draft to the service, which keeps the time and sends it once, also after a restart. */
export function sendDraftLater(sdk: MoguriSdk, editor: DraftEditor, at: string): Promise<unknown> {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return editor.submit((revision) => sdk.scheduledPrompts.create(editor.sessionId, { kind: "at", at, timeZone, ...scheduleLocalTime(Date.parse(at), timeZone) }, revision));
}
/** Takes a scheduled prompt back into its chat's draft. The text is saved there before the schedule is cancelled, so it is never in neither place. */
export async function returnToDraft(sdk: MoguriSdk, session: Session, editor: DraftEditor, prompt: ScheduledPrompt): Promise<void> {
  editor.receive(session.draft);
  if (written(editor.getState()) || editor.getState().pendingAttachments.length) throw new Error("This chat has another draft. Send or discard it first; the scheduled prompt was not changed.");
  editor.edit(prompt.text, prompt.attachments); await editor.flush();
  try { await sdk.scheduledPrompts.cancel(prompt.id, prompt.revision); }
  catch (error) {
    await sdk.refresh().catch(() => { throw new Error("The connection was lost. The text is in Drafts and may still be scheduled too. Check Scheduled before you send it."); });
    if (sdk.scheduledPrompts.list(session.id).find((other) => other.id === prompt.id)?.status === "cancelled") return;
    // It may have been sent meanwhile; a copy left in the draft could be sent twice.
    if (editor.getState().text === prompt.text) { editor.edit("", []); await editor.flush(); }
    throw error;
  }
}
export const failure = (error: unknown, fallback: string): string => error instanceof Error ? error.message : fallback;
/** Single letters skim an Inbox folder. They stay out of the way while the user types or has a menu open. */
export function useInboxKeys(container: RefObject<HTMLElement | null>, paused: boolean, handle: (key: string) => boolean): void {
  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (event.defaultPrevented || event.isComposing || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || paused || !target ||
        !(target === document.body || container.current?.contains(target)) || target.closest("input, textarea, select, [contenteditable='true'], dialog, [popover]")) return;
      if (handle(event.key.toLowerCase())) event.preventDefault();
    };
    window.addEventListener("keydown", press); return () => window.removeEventListener("keydown", press);
  });
}

/** Runs an action, such as moving focus, once what was selected with it is on the page. A bare animation frame can come before React has drawn it. */
export function useAfterRender(): (run: () => void) => void {
  const [request, setRequest] = useState<{ run: () => void } | null>(null);
  useEffect(() => {
    if (!request) return;
    const frame = requestAnimationFrame(request.run);
    return () => cancelAnimationFrame(frame);
  }, [request]);
  return (run) => setRequest({ run });
}
