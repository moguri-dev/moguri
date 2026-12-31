import { limitContinuesAtReset, limitResumeRefusal, type Session, type Snapshot } from "@moguri-dev/sdk";

/** A chat a usage limit stopped, with its own choice to continue when the limit resets (D125). */
export interface LimitResetChoice {
  /** When Moguri may continue by itself, or null when only the user can. */
  resumeAt: string | null;
  /** Whether the chat continues at `resumeAt`: its own choice, else the profile setting. */
  automatic: boolean;
  /** Whether the chat chose for itself instead of following the setting. */
  own: boolean;
  /** Why this limit cannot continue by itself, or null. */
  refusal: string | null;
}

export function limitResetChoice(session: Pick<Session, "interruption">, settings: Pick<Snapshot["settings"]["values"], "interactions">): LimitResetChoice | null {
  const limit = session.interruption?.cause === "limit" ? session.interruption.limit : undefined;
  if (!limit) return null;
  const refusal = limitResumeRefusal(limit);
  return { resumeAt: limit.resumeAt, own: limit.automatic !== undefined, refusal,
    automatic: !refusal && limitContinuesAtReset(limit, settings.interactions.continueAfterLimit !== false) };
}

/** Chats a usage limit stopped that could continue by themselves but are not set to. */
export const limitChatsToContinue = (snapshot: Pick<Snapshot, "sessions" | "settings">): Session[] => snapshot.sessions.filter((session) => {
  const choice = limitResetChoice(session, snapshot.settings.values);
  return choice !== null && !choice.refusal && !choice.automatic;
});

/** What `sessions.continueAllAtReset` did, as one sentence per outcome. */
export function describeContinueAll(result: { changed: string[]; skipped: { sessionId: string; reason: string }[] }, title: (sessionId: string) => string): { notice: string; skipped: string } {
  const count = result.changed.length;
  return {
    notice: count ? `${count} ${count === 1 ? "chat continues" : "chats continue"} when the limit resets.` : result.skipped.length ? "" : "Every chat a usage limit stopped already continues at its reset.",
    skipped: result.skipped.map((entry) => `${title(entry.sessionId)}: ${entry.reason}`).join(" "),
  };
}

/** Whether a chat no limit has stopped yet will continue at the reset: its own choice, else the profile setting. */
export const limitContinuation = (session: Pick<Session, "continueAtReset">, interactions: Pick<Snapshot["settings"]["values"]["interactions"], "continueAfterLimit">): boolean =>
  session.continueAtReset ?? interactions.continueAfterLimit !== false;
