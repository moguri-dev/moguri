import { useEffect, useRef, useState } from "react";
import { describeInterruption, interruptedSessions, sessionTitle, type MoguriSdk, type Session, type Snapshot } from "@moguri-dev/sdk";
import { Alert } from "./Alert.tsx";
import { Icon } from "./Icon.tsx";
import { LimitAlternativesOffer } from "./HarnessAccounts.tsx";
import { describeContinueAll, limitChatsToContinue, limitResetChoice } from "./limit-reset.ts";
import { upcomingTime } from "./times.tsx";

const key = (session: Session) => `${session.id}:${session.interruption?.at ?? ""}`;
const message = (error: unknown) => error instanceof Error ? error.message : "The chat could not be continued.";

/** After a restart, asks once per interruption whether to continue chats that a quit, restart or crash stopped (D51). */
export function InterruptedWorkPrompt({ sdk, snapshot, open, modal }: { sdk: MoguriSdk; snapshot: Snapshot; open: (id: string) => void; modal: (open: boolean) => void }) {
  const [seen, setSeen] = useState(() => new Set<string>());
  const sessions = interruptedSessions(snapshot.sessions);
  const unseen = sessions.filter((session) => !seen.has(key(session)));
  if (snapshot.settings.values.interactions.continueInterrupted === "always" || !unseen.length) return null;
  return <InterruptedWorkDialog sdk={sdk} snapshot={snapshot} sessions={sessions} open={open} modal={modal}
    close={() => setSeen((current) => new Set([...current, ...sessions.map(key)]))} />;
}

function InterruptedWorkDialog({ sdk, snapshot, sessions, open, modal, close }: {
  sdk: MoguriSdk; snapshot: Snapshot; sessions: Session[]; open: (id: string) => void; modal: (open: boolean) => void; close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null), primary = useRef<HTMLButtonElement>(null), pending = useRef(false);
  const [always, setAlways] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState("");
  useEffect(() => {
    const previous = document.activeElement;
    dialog.current?.showModal(); primary.current?.focus(); modal(true);
    return () => { modal(false); if (previous instanceof HTMLElement && previous.isConnected) previous.focus(); };
  }, [modal]);
  const act = async (work: () => Promise<string | void>) => {
    if (pending.current) return;
    pending.current = true; setBusy(true); setError("");
    try { const failure = await work(); if (failure) setError(failure); }
    catch (cause) { setError(message(cause)); }
    finally { pending.current = false; setBusy(false); }
  };
  const continueAll = () => act(async () => {
    if (always) {
      const settings = sdk.settings.get();
      if (!settings) throw new Error("Reconnect this profile before saving the restart choice.");
      await sdk.settings.update({ ...settings.values, interactions: { ...settings.values.interactions, continueInterrupted: "always" } }, settings.revision);
    }
    const failed = (await sdk.sessions.continueAllInterrupted()).filter((result) => result.error);
    if (!failed.length) { close(); return; }
    return failed.map((result) => `${title(result.sessionId)}: ${result.error}`).join(" ");
  });
  const title = (id: string) => { const session = sessions.find((value) => value.id === id); return session ? sessionTitle(session) : id; };
  const waiting = limitChatsToContinue(snapshot);
  const project = (session: Session) => snapshot.projects.find((value) => value.id === session.projectId)?.name;
  return <dialog ref={dialog} className="workspace-dialog interrupted-work-dialog" aria-label="Continue interrupted work"
    onCancel={(event) => { event.preventDefault(); if (!pending.current) close(); }}>
    <header><h2>Continue interrupted work?</h2></header>
    <p>These chats were working when Moguri stopped. Continuing asks the agent to check where it left off first; nothing it already did is repeated, and prompts you held stay held.</p>
    <ul className="interrupted-work-list" aria-label="Interrupted chats">{sessions.map((session) => <li key={session.id}>
      <div><strong>{sessionTitle(session)}</strong>{project(session) && <span className="fine-print"> in {project(session)}</span>}
        <p className="fine-print">{describeInterruption(session.interruption!, limitResetChoice(session, snapshot.settings.values)?.automatic)}</p></div>
      <div className="interrupted-work-actions">
        <button type="button" className="quiet" disabled={busy} onClick={() => { open(session.id); close(); }}>Open</button>
        <button type="button" className="quiet" disabled={busy} onClick={() => void act(() => sdk.sessions.dismissInterruption(session.id).then(() => undefined))}>Dismiss</button>
        <button type="button" disabled={busy} onClick={() => void act(() => sdk.sessions.continueInterrupted(session.id).then(() => undefined))}>Continue</button>
      </div>
    </li>)}</ul>
    <label className="check-setting"><input type="checkbox" checked={always} disabled={busy} onChange={(event) => setAlways(event.target.checked)} />Don't ask again: continue all automatically after a restart</label>
    {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}
    {notice && <p className="fine-print" role="status">{notice}</p>}
    <footer>{waiting.length > 0 && <button type="button" disabled={busy} onClick={() => void act(async () => {
        const outcome = describeContinueAll(await sdk.sessions.continueAllAtReset(), title);
        setNotice(outcome.notice); return outcome.skipped || undefined;
      })}>Continue all at reset ({waiting.length})</button>}
      <button type="button" disabled={busy} onClick={close}>Not now</button>
      <button ref={primary} type="button" className="primary" disabled={busy} onClick={() => void continueAll()}>Continue all</button></footer>
  </dialog>;
}

/** In-chat reminder with Continue and Dismiss while this chat's interrupted work waits. A usage limit also offers to continue at its reset (D125). */
export function InterruptedNotice({ sdk, snapshot, session, run }: { sdk: MoguriSdk; snapshot: Snapshot; session: Session; run: (operation: () => Promise<unknown>) => Promise<void> }) {
  const [busy, setBusy] = useState(false), [outcome, setOutcome] = useState<{ notice: string; skipped: string } | null>(null);
  if (!session.interruption) return null;
  const act = (operation: () => Promise<unknown>) => { setBusy(true); setOutcome(null); void run(operation).finally(() => setBusy(false)); };
  const limit = limitResetChoice(session, snapshot.settings.values), others = limit ? limitChatsToContinue(snapshot).filter((value) => value.id !== session.id) : [];
  const title = (id: string) => { const value = snapshot.sessions.find((entry) => entry.id === id); return value ? sessionTitle(value) : id; };
  return <section className="continuation-status interrupted-notice has-dismiss" role="status" aria-label="Interrupted work" data-interruption={session.interruption.cause}>
    <div><strong>{limit ? "Stopped at the usage limit" : "Interrupted when Moguri stopped"}</strong>
      <p>{describeInterruption(session.interruption, limit?.automatic)}. Continue asks the agent to check where it left off first.</p>
      {limit && (limit.resumeAt && !limit.refusal ?
        <label className="check-setting"><input type="checkbox" role="switch" checked={limit.automatic} disabled={busy}
          onChange={(event) => act(() => sdk.sessions.setContinueAtReset(session.id, event.target.checked))} />Continue automatically at <time dateTime={limit.resumeAt}>{upcomingTime(limit.resumeAt)}</time></label> :
        <p className="fine-print">{limit.refusal ?? "This limit gave no reset time, so only you can continue it."}</p>)}
      {limit && <LimitAlternativesOffer sdk={sdk} snapshot={snapshot} session={session} busy={busy} act={act} />}
      {outcome?.notice && <p className="fine-print">{outcome.notice}</p>}
      {outcome?.skipped && <Alert as="p" className="inline-error" role="alert">{outcome.skipped}</Alert>}</div>
    <div className="interrupted-work-actions">
      {others.length > 0 && <button type="button" className="quiet" disabled={busy} title="Turns this on for every chat a usage limit stopped"
        onClick={() => act(async () => setOutcome(describeContinueAll(await sdk.sessions.continueAllAtReset(), title)))}>Continue all at reset ({others.length + (limit && !limit.automatic && !limit.refusal ? 1 : 0)})</button>}
      <button type="button" disabled={busy} onClick={() => act(() => sdk.sessions.continueInterrupted(session.id))}>{limit ? "Continue now" : "Continue"}</button>
    </div>
    <button type="button" className="icon-button banner-dismiss" aria-label="Dismiss" title="Dismiss" disabled={busy} onClick={() => act(() => sdk.sessions.dismissInterruption(session.id))}><Icon name="Close" /></button>
  </section>;
}
