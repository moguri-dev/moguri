import { attentionSnoozed, compareAttentionTriage, type Attention, type AttentionTriage, type Snapshot } from "@moguri-dev/sdk";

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
/** Opening a chat reads what it shows. CI, GitHub work and ready pull requests are read in the Inbox, and a snoozed entry waits for its time. */
export const readByOpeningChat = (entry: Attention): boolean => !entry.deleted && !entry.acknowledged && !attentionSnoozed(entry) && !["ci", "my-work", "pr-ready"].includes(entry.reason);
export const triageIcons: Record<AttentionTriage, string> = {
  question: "Question", approval: "Hand", "possible-question": "Comment", failure: "Attention", "pr-ready": "PRMerged", review: "ReadOnly", update: "Waiting",
};
/** The value of a `datetime-local` field for a local time. */
export function localInput(value: Date): string {
  const two = (part: number) => String(part).padStart(2, "0");
  return `${value.getFullYear()}-${two(value.getMonth() + 1)}-${two(value.getDate())}T${two(value.getHours())}:${two(value.getMinutes())}`;
}
