import type { Session, Snapshot } from "@moguri-dev/sdk";

export function unreadSession(session: Session, snapshot: Snapshot): boolean {
  const entry = snapshot.attention.findLast((entry) => entry.sessionId === session.id && entry.active);
  return session.unread || Boolean(snapshot.settings.values.notifications.inApp && entry && !entry.acknowledged);
}
