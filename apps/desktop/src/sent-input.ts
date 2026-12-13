import { useEffect, useRef, useState } from "react";
import { pendingInputStatus, type Attachment, type DraftPendingInput, type Session } from "@moguri-dev/sdk";

export interface SentInput { text: string; attachments: Attachment[]; at: number; status: string; queueItemId: string | null }
type QueueOwner = Pick<Session, "turnId" | "queue">;
/** How long an acknowledged prompt may stay shown as sent while its turn has not started yet. A paused or blocked session then shows it in the queue. */
export const SENT_BRIDGE_MS = 15_000;

/** A pending input that waits behind the running turn (or is held) belongs in the queue list, not the transcript. */
export const queuesBehindTurn = (input: Pick<DraftPendingInput, "held" | "delivery">, session: Pick<Session, "turnId">): boolean =>
  input.held || input.delivery === "queue" && Boolean(session.turnId);

/** The acknowledged queue item that continues a just-sent input until its turn starts. */
export function bridgedQueueItem(sent: Pick<SentInput, "text">, session: QueueOwner): Session["queue"][number] | undefined {
  if (session.turnId) return undefined;
  const next = session.queue.find((item) => item.delivery !== "steer" && !item.held);
  return next && !next.command && next.text === sent.text ? next : undefined;
}

/**
 * A prompt the user just sent, shown as sent with a working indicator from the moment they press Enter: first while the
 * service has not acknowledged it, then while its acknowledged queue item waits the short moment before its turn starts.
 * Acknowledgement still happens; it is just not something the user has to watch.
 */
export function useSentInput(pending: DraftPendingInput | null, session: QueueOwner): SentInput | null {
  const remembered = useRef<{ text: string; attachments: Attachment[]; at: number; settledAt: number | null } | null>(null);
  const [, tick] = useState(0);
  const shown = pending && !queuesBehindTurn(pending, session) ? pending : null;
  if (shown && (!remembered.current || remembered.current.settledAt !== null || remembered.current.text !== shown.text)) {
    remembered.current = { text: shown.text, attachments: shown.attachments, at: Date.now(), settledAt: null };
  }
  const memory = remembered.current;
  if (!shown && memory && memory.settledAt === null) memory.settledAt = pending ? null : Date.now();
  const bridged = !shown && memory?.settledAt != null && Date.now() - memory.settledAt < SENT_BRIDGE_MS ? bridgedQueueItem(memory, session) : undefined;
  if (!shown && memory?.settledAt != null && !bridged) remembered.current = null;
  const settledAt = bridged ? memory!.settledAt! : null;
  useEffect(() => {
    if (settledAt === null) return;
    const timer = window.setTimeout(() => tick((value) => value + 1), Math.max(0, settledAt + SENT_BRIDGE_MS - Date.now()) + 10);
    return () => window.clearTimeout(timer);
  }, [settledAt]);
  if (shown) return { text: shown.text, attachments: shown.attachments, at: memory!.at, status: pendingInputStatus(shown), queueItemId: null };
  return bridged ? { text: memory!.text, attachments: memory!.attachments, at: memory!.at, status: "Starting...", queueItemId: bridged.id } : null;
}
