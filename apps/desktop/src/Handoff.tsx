import { useEffect, useRef, useState } from "react";
import { HANDOFF_NOTE_BYTES, sessionTitle, type HandoffKind, type HandoffTarget, type HostStatus, type MoguriSdk, type Session, type Snapshot } from "@moguri-dev/sdk";
import { Alert } from "./Alert.tsx";
import { Icon } from "./Icon.tsx";
import { ModalDialog } from "./ModalDialog.tsx";
import { ModelChoices } from "./ModelChoices.tsx";

const failure = (error: unknown) => error instanceof Error ? error.message : "Nothing was sent.";
const bytes = (text: string) => new TextEncoder().encode(text).length;
/** A select value: a model ID, or a custom agent marked with `persona:`. */
export const chosenTarget = (value: string): HandoffTarget => value.startsWith("persona:") ? { personaId: value.slice(8) } : { modelId: value };

/** Gives this chat's task to another agent, or asks one for a read-only opinion. The user sees and edits everything it will be told (D148). */
export function HandoffDialog({ sdk, snapshot, session, close, openSession, notice }: {
  sdk: MoguriSdk; snapshot: Snapshot; session: Session; close: () => void; openSession: (id: string) => Promise<void>; notice: (text: string) => void;
}) {
  const [kind, setKind] = useState<HandoffKind>("handoff"), [target, setTarget] = useState(""), [note, setNote] = useState(""), [loading, setLoading] = useState(true);
  const [hosts, setHosts] = useState<HostStatus[]>([]), [hostId, setHostId] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState(""), edited = useRef(false);
  const models = snapshot.provider.models.filter((model) => !model.synthetic), agents = snapshot.personas.filter((persona) => persona.status === "enabled"), remote = kind === "handoff" ? hosts.find((host) => host.id === hostId) : undefined;
  useEffect(() => { void sdk.hosts.list().then(setHosts, (problem: unknown) => console.error("Listing paired computers failed:", failure(problem))); }, [sdk]);
  useEffect(() => {
    if (edited.current) return;
    let live = true; setLoading(true);
    void sdk.handoff.note(session.id, { kind }).then((text) => { if (live && !edited.current) setNote(text); }, (problem: unknown) => { if (live) setError(failure(problem)); }).finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [sdk, session.id, kind]);
  const tooLong = bytes(note) > HANDOFF_NOTE_BYTES;
  const send = async () => {
    setBusy(true); setError("");
    try {
      if (remote) {
        const moved = await sdk.handoff.toHost(session.id, target, remote.id, { full: note });
        close(); notice(`${remote.name} continues "${moved.title}". This chat stays as it is.`); return;
      }
      const created = await (kind === "handoff" ? sdk.handoff.start : sdk.handoff.advise)(session.id, chosenTarget(target), { full: note });
      close(); await openSession(created.sessionId);
    } catch (problem) { console.error("Handoff:", failure(problem)); setError(failure(problem)); setBusy(false); }
  };
  return <ModalDialog label="Hand off" className="handoff-dialog" busy={busy} close={close}>
    <header><h2>{kind === "handoff" ? "Hand this task to another agent" : "Ask for a second opinion"}</h2></header>
    <form onSubmit={(event) => { event.preventDefault(); void send(); }}>
      <div className="pr-segmented" role="group" aria-label="What to do">{(["handoff", "advice"] as const).map((value) =>
        <button key={value} type="button" aria-pressed={kind === value} disabled={busy} onClick={() => setKind(value)}>{value === "handoff" ? "Hand off" : "Second opinion"}</button>)}</div>
      <p>{kind === "handoff" ? remote ? `A new chat on ${remote.name} continues in its own copy of the project. Commit and push your work first.` : "A new chat continues in the same folder and branch. This one stays as it is." :
        "The other agent looks at the files and changes nothing. Its answer comes back here, and the work stays in this chat."}</p>
      <label className="setting-field">{kind === "handoff" ? "Who continues" : "Who to ask"}<select value={target} required disabled={busy} onChange={(event) => setTarget(event.target.value)}>
        <option value="" disabled>Choose a model{agents.length && !remote ? " or custom agent" : ""}</option>
        {!remote && agents.length > 0 && <optgroup label="Custom agents">{agents.map((persona) => <option key={persona.id} value={`persona:${persona.id}`}>{persona.name} (@{persona.handle})</option>)}</optgroup>}
        <ModelChoices snapshot={snapshot} models={models} /></select></label>
      {kind === "handoff" && hosts.length > 0 && <label className="setting-field">Where<select value={hostId} disabled={busy} onChange={(event) => { setHostId(event.target.value); if (target.startsWith("persona:")) setTarget(""); }}>
        <option value="">This computer</option>{hosts.map((host) => <option key={host.id} value={host.id}>{host.name}</option>)}</select></label>}
      <label className="setting-field">What it is told<textarea rows={12} value={note} disabled={busy || loading} required onChange={(event) => { edited.current = true; setNote(event.target.value); }} /></label>
      <p className="fine-print">{tooLong ? "This note is too long. Shorten it before sending." : "It gets only this note and the files, not the conversation."}</p>
      {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}
      <footer><button type="button" disabled={busy} onClick={close}>Cancel</button>
        <button type="submit" className="primary" disabled={busy || loading || !target || !note.trim() || tooLong}>{kind === "handoff" ? "Hand off" : "Ask"}</button></footer>
    </form>
  </ModalDialog>;
}

/** Says where a task went or came from, and sends advice back to the chat that asked for it. */
export function HandoffNotice({ sdk, snapshot, session, openSession, run }: { sdk: MoguriSdk; snapshot: Snapshot; session: Session; openSession: (id: string) => Promise<void>; run: (operation: () => Promise<unknown>) => Promise<void> }) {
  const [busy, setBusy] = useState(false), named = (id: string) => snapshot.sessions.find((value) => value.id === id);
  const to = session.handedOff && named(session.handedOff.targetSessionId), from = session.handoffFrom && named(session.handoffFrom.sessionId), advice = session.handoffFrom?.kind === "advice";
  if (!session.handedOff && !session.handoffFrom) return null;
  const link = (value: Session) => <button type="button" className="quiet" onClick={() => void openSession(value.id)}>{sessionTitle(value, 80, "New chat")}</button>;
  const ready = !session.turnId && session.messages.some((message) => message.role === "assistant" && message.text.trim());
  return <section className="handoff-notice" role="note" aria-label="Handoff"><Icon name="Handoff" />
    {session.handedOff && <span>Handed off. {to ? <>{link(to)} continues this task.</> : "The chat that took over was deleted."}</span>}
    {session.handoffFrom && <span>{advice ? "Second opinion for " : "Took over from "}{from ? link(from) : "a deleted chat"}</span>}
    {advice && from && <button type="button" disabled={busy || !ready} title={ready ? undefined : "Wait for the reply first"} onClick={() => {
      setBusy(true); void run(async () => { const used = await sdk.handoff.useAdvice(session.id); await openSession(used.sessionId); }).finally(() => setBusy(false));
    }}>Send advice to that chat</button>}
  </section>;
}
