import { attentionSnoozed, type Session, type Snapshot } from "@moguri-dev/sdk";

export function unreadSession(session: Session, snapshot: Snapshot): boolean {
  const entry = snapshot.attention.findLast((entry) => entry.sessionId === session.id && entry.active && !attentionSnoozed(entry));
  return session.unread || Boolean(snapshot.settings.values.notifications.inApp && entry && !entry.acknowledged);
}
