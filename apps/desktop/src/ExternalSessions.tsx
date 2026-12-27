import { useEffect, useState, type ReactNode } from "react";
import { EXTERNAL_UNMETERED_NOTICE, externalApprovalStatusLabel, externalKindLabel, externalSessionsEnabled, externalStateLabel, externalStatusLine, sortExternalSessions,
  type ExternalActionAvailability, type ExternalActivity, type ExternalApproval, type ExternalHooksPreview, type ExternalSession, type ExternalStatus, type ExternalTranscriptEntry, type MoguriSdk, type Snapshot } from "@moguri-dev/sdk";
import { Alert } from "./Alert.tsx";
import { Icon } from "./Icon.tsx";
import { ModalDialog } from "./ModalDialog.tsx";
import { UnifiedDiff } from "./UnifiedDiff.tsx";
import { approvalCountdown, approvalSecondsLeft, EXTERNAL_APPROVAL_RULE, externalStatusText, externalTitle, hookChangeSummary, waitingExternal } from "./external-sessions.ts";
import { dayTime } from "./times.tsx";

const failure = (error: unknown, fallback: string) => error instanceof Error ? error.message : fallback;

/** The watcher, listener and hook as the service sees them, read again when the snapshot's external part changes. */
function useExternalStatus(sdk: MoguriSdk, snapshot: Snapshot): { status: ExternalStatus | null; error: string } {
  const [status, setStatus] = useState<ExternalStatus | null>(null), [error, setError] = useState("");
  const enabled = externalSessionsEnabled(snapshot.settings.values), record = snapshot.external?.hooks, hooks = record ? `${record.revision}:${record.installed}:${record.at}` : "", watch = snapshot.external?.watch?.status ?? "";
  useEffect(() => {
    let current = true;
    sdk.external.status().then((value) => { if (current) { setStatus(value); setError(""); } })
      .catch((problem: unknown) => { const text = failure(problem, "The external session status could not be read."); console.error("External sessions:", text); if (current) setError(text); });
    return () => { current = false; };
  }, [sdk, enabled, hooks, watch]);
  return { status, error };
}

/** Redraws once a second while something counts down. */
function useSeconds(active: boolean): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { if (!active) return; const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, [active]);
  return now;
}

/** One permission request of a Claude Code session, with the user's own answer (D127). The view and the Inbox show the same card. */
export function ExternalApprovalCard({ sdk, approval, session, open }: { sdk: MoguriSdk; approval: ExternalApproval; session: ExternalSession | null; open?: () => void }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), waiting = approval.status === "waiting", now = useSeconds(waiting);
  const answer = async (allow: boolean) => {
    setBusy(true); setError("");
    try { await sdk.external.respond(approval.id, allow); }
    catch (problem) { const text = failure(problem, "The answer was not delivered."); console.error("External approval:", text); setError(text); }
    finally { setBusy(false); }
  };
  return <section className="approval external-approval" aria-label={`Permission request from ${externalTitle(session)}`} data-approval-status={approval.status}><div className="approval-body">
    <div className="approval-heading"><span className="attention-dot" /><strong>Claude Code asks to use {approval.tool}</strong><span>{externalTitle(session)}</span></div>
    {approval.preview ? <pre className="external-preview" tabIndex={0}>{approval.preview}</pre> : <p className="fine-print">Claude Code sent no preview of this call.</p>}
    {session && <p className="fine-print path">Working directory: {session.cwd}</p>}
    <p className="fine-print">{EXTERNAL_APPROVAL_RULE} {waiting ? approvalCountdown(approvalSecondsLeft(approval, now)) : externalApprovalStatusLabel(approval)}</p>
    {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}
  </div>
  {waiting && <div className="approval-footer"><div className="approval-actions">
    {open && <button type="button" disabled={busy} onClick={open}>Open session</button>}
    <button type="button" disabled={busy} onClick={() => void answer(false)}>Deny</button>
    <button type="button" className="primary" disabled={busy} onClick={() => void answer(true)}>Allow this call</button></div></div>}
  </section>;
}

/** Waiting external permission requests, for the top of the Inbox. They are live requests, not Inbox entries: they have no read state. */
export function ExternalApprovalsInbox({ sdk, snapshot, open }: { sdk: MoguriSdk; snapshot: Snapshot; open: (id: string) => void }) {
  const waiting = waitingExternal(snapshot);
  if (!waiting.length) return null;
  return <section className="external-inbox" aria-label="Claude Code permission requests">
    <h2>Claude Code is waiting for you ({waiting.length})</h2>
    {waiting.map(({ approval, session }) => <ExternalApprovalCard key={approval.id} sdk={sdk} approval={approval} session={session} open={session ? () => open(session.id) : undefined} />)}
  </section>;
}

/** The sidebar group of Claude Code sessions started outside Moguri. Hidden while the feature is off and nothing is listed. */
export function ExternalSessionsGroup({ snapshot, selectedId, open }: { snapshot: Snapshot; selectedId: string | null; open: (id: string) => void }) {
  const sessions = sortExternalSessions(snapshot.external?.sessions ?? []).filter((session) => session.state !== "gone" && !session.adoptedSessionId);
  if (!externalSessionsEnabled(snapshot.settings.values) && !sessions.length) return null;
  const waiting = new Set(waitingExternal(snapshot).map((entry) => entry.approval.externalSessionId));
  return <section className="project-group external-sessions" aria-label="External sessions">
    <header className="project-row"><span className="project-name"><Icon name="External" /><span className="project-label">External sessions</span></span></header>
    {!sessions.length && <p className="nav-empty nav-empty-nested">No Claude Code session is running outside Moguri.</p>}
    {sessions.map((session) => <div className="session-row" key={session.id}>
      <button type="button" className={`session-link ${selectedId === session.id ? "selected" : ""}`.trim()} data-external-session-id={session.id} aria-current={selectedId === session.id ? "page" : undefined} data-external-state={session.state} onClick={() => open(session.id)}>
        <span className="status-dot session-status-dot" data-session-state={waiting.has(session.id) || session.state === "waiting" ? "approval" : session.state === "working" ? "running" : session.state === "failed" ? "failed" : "idle"} aria-hidden="true" />
        <span className="session-link-text"><span>{externalTitle(session)}</span>
          <small className="session-location">{externalKindLabel(session)}, {externalStateLabel(session.state).toLowerCase()}</small>
          {waiting.has(session.id) && <small title="A permission request waits for your answer">Needs your answer</small>}</span>
      </button></div>)}
  </section>;
}

function ActionButton({ action, busy, className, onClick, children }: { action: ExternalActionAvailability; busy: boolean; className?: string; onClick: () => void; children: ReactNode }) {
  return <button type="button" className={className} disabled={busy || !action.available} title={action.reason ?? undefined} onClick={onClick}>{children}</button>;
}
const activityLabel: Record<ExternalActivity["kind"], string> = { session_start: "Session started", prompt: "Prompt", tool: "Tool", permission: "Permission request", notification: "Notification", stop: "Stopped", session_end: "Session ended" };

/** One external Claude Code session: read-mostly, with the answers and steering the SDK says are possible now (D127). */
export function ExternalSessionView({ sdk, snapshot, id, back, chooseSession, openSettings }: {
  sdk: MoguriSdk; snapshot: Snapshot; id: string; back: () => void; chooseSession: (id: string) => Promise<void>; openSettings: () => void;
}) {
  const session = snapshot.external?.sessions.find((entry) => entry.id === id) ?? null, { status } = useExternalStatus(sdk, snapshot);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState("");
  const [note, setNote] = useState(""), [prompt, setPrompt] = useState("");
  const [activity, setActivity] = useState<ExternalActivity[]>([]), [transcript, setTranscript] = useState<{ entries: ExternalTranscriptEntry[]; truncated: boolean } | null>(null);
  const seen = session?.lastActivityAt ?? session?.lastSeenAt ?? "";
  useEffect(() => {
    let current = true;
    sdk.external.activity(id, 50).then((entries) => { if (current) setActivity(entries); })
      .catch((problem: unknown) => console.error("External session activity:", failure(problem, "unknown")));
    return () => { current = false; };
  }, [sdk, id, seen]);
  if (!session) return <section className="external-session" aria-label="External session"><header className="global-toolbar"><button className="icon-button" aria-label="Back to chat" onClick={back}><Icon name="Back" /></button><h1>External session</h1></header>
    <p role="status">This Claude Code session is no longer listed.</p></section>;
  const actions = sdk.external.actions(id, status ? { status } : undefined);
  const unknown: ExternalActionAvailability = { available: false, reason: "This session is no longer listed." };
  const can = (name: "adopt" | "note" | "prompt" | "respond" | "stop" | "transcript") => actions?.[name] ?? unknown;
  const act = async (action: () => Promise<unknown>, done = ""): Promise<boolean> => {
    setBusy(true); setError(""); setNotice("");
    try { await action(); setNotice(done); return true; }
    catch (problem) { const text = failure(problem, "Nothing was changed."); console.error("External session:", text); setError(text); return false; }
    finally { setBusy(false); }
  };
  const approvals = (snapshot.external?.approvals ?? []).filter((approval) => approval.externalSessionId === id);
  const waiting = approvals.filter((approval) => approval.status === "waiting"), closed = approvals.filter((approval) => approval.status !== "waiting").slice(0, 5);
  const recent = (snapshot.external?.actions ?? []).filter((action) => action.externalSessionId === id).slice(-5);
  return <section className="external-session" aria-label={`External session ${externalTitle(session)}`}>
    <header className="global-toolbar"><button className="icon-button" aria-label="Back to chat" onClick={back}><Icon name="Back" /></button><h1>{externalTitle(session)}</h1></header>
    <div className="external-session-body">
      <dl className="facts">
        <dt>Status</dt><dd>{externalStatusLine(session)}</dd>
        <dt>Kind</dt><dd>{externalKindLabel(session)}</dd>
        <dt>Folder</dt><dd className="path">{session.cwd}</dd>
        {session.summary && <><dt>Latest</dt><dd>{session.summary}</dd></>}
      </dl>
      <p className="fine-print">{EXTERNAL_UNMETERED_NOTICE}</p>
      {!snapshot.external?.hooks?.installed && <p className="fine-print" role="status">The hook is not installed, so this session shows no live activity and takes no approval or note from Moguri.{" "}
        <button type="button" className="quiet" onClick={openSettings}>Open its setting</button></p>}
      {waiting.map((approval) => <ExternalApprovalCard key={approval.id} sdk={sdk} approval={approval} session={session} />)}
      {!waiting.length && !can("respond").available && can("respond").reason && <p className="fine-print">{can("respond").reason}</p>}
      <p className="fine-print" role="status" aria-label="External session status">{notice}</p>
      {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}

      <section aria-label="Notes for Claude">
        <h2>Note for Claude</h2>
        <p className="fine-print">Claude reads a queued note when this session next stops or takes a prompt. {can("note").reason}</p>
        <form onSubmit={(event) => { event.preventDefault(); if (note.trim()) void act(() => sdk.external.note(id, note.trim()), "The note is queued.").then((done) => { if (done) setNote(""); }); }}>
          <textarea aria-label="Note for Claude" rows={2} value={note} disabled={busy || !can("note").available} onChange={(event) => setNote(event.target.value)} />
          <ActionButton action={can("note")} busy={busy || !note.trim()} onClick={() => void act(() => sdk.external.note(id, note.trim()), "The note is queued.").then((done) => { if (done) setNote(""); })}>Queue note</ActionButton>
        </form>
        {session.notes.length > 0 && <ul className="external-notes" aria-label="Queued notes">{session.notes.map((queued) => <li key={queued.id}><span>{queued.text}</span>
          <button type="button" disabled={busy} onClick={() => void act(() => sdk.external.withdrawNote(queued.id), "The note was withdrawn.")}>Withdraw</button></li>)}</ul>}
      </section>

      <section aria-label="Steer this session">
        <h2>Prompt and stop</h2>
        <p className="fine-print">Only a Claude Code background session takes a new prompt or a stop from here. {can("prompt").reason ?? can("stop").reason}</p>
        <textarea aria-label="Prompt for Claude Code" rows={2} value={prompt} disabled={busy || !can("prompt").available} onChange={(event) => setPrompt(event.target.value)} />
        <div className="button-row">
          <ActionButton action={can("prompt")} busy={busy || !prompt.trim()} className="primary" onClick={() => void act(() => sdk.external.prompt(id, prompt.trim()), "The prompt was sent to Claude Code.").then((done) => { if (done) setPrompt(""); })}>Send prompt</ActionButton>
          <ActionButton action={can("stop")} busy={busy} onClick={() => void act(() => sdk.external.stop(id), "Claude Code was asked to stop this session.")}>Stop session</ActionButton>
        </div>
        {recent.length > 0 && <ul className="fine-print" aria-label="Recent prompts and stops">{recent.map((action) => <li key={action.id}>{action.kind === "prompt" ? "Prompt" : "Stop"}: {action.status === "exited" ? `finished${action.exitCode ? ` with exit code ${action.exitCode}` : ""}` :
          action.status === "started" ? "started" : "not confirmed"}{action.copied ? ", continued in a copy under a new session id" : ""}{action.diagnostic ? `. ${action.diagnostic}` : ""}</li>)}</ul>}
      </section>

      <section aria-label="Take over">
        <h2>Take over</h2>
        <p className="fine-print">Starts a new Moguri chat on the Claude Agent harness from a copy of this conversation. The Claude Code session keeps its own history. {can("adopt").reason}</p>
        <ActionButton action={can("adopt")} busy={busy} onClick={() => void act(async () => { const result = await sdk.external.adopt(id); if (result.id) await chooseSession(result.id); })}>Take over into a Moguri chat</ActionButton>
      </section>

      <section aria-label="Activity">
        <h2>Activity</h2>
        {!activity.length && <p className="panel-empty-text">No activity was recorded for this session.</p>}
        <ol className="external-activity">{activity.map((entry) => <li key={entry.id} data-outcome={entry.outcome ?? undefined}><time dateTime={entry.at}>{dayTime(entry.at)}</time>{" "}
          <strong>{activityLabel[entry.kind]}{entry.tool ? ` ${entry.tool}` : ""}{entry.outcome === "failed" ? " (failed)" : ""}</strong>{entry.preview ? ` ${entry.preview}` : ""}</li>)}</ol>
        {closed.length > 0 && <ul className="fine-print" aria-label="Answered permission requests">{closed.map((approval) => <li key={approval.id}>{approval.tool}: {externalApprovalStatusLabel(approval)}</li>)}</ul>}
        <ActionButton action={can("transcript")} busy={busy} onClick={() => void act(async () => setTranscript(await sdk.external.transcript(id, 50)))}>{transcript ? "Read the transcript again" : "Show Claude Code's transcript"}</ActionButton>
        {transcript && <div className="external-transcript" role="region" aria-label="Claude Code transcript" tabIndex={0}>
          <p className="fine-print">Read from Claude Code's own file now. Moguri does not store it.{transcript.truncated ? " Only the end is shown." : ""}</p>
          {transcript.entries.map((entry, index) => <p key={index} data-role={entry.role}><strong>{entry.role === "user" ? "User" : "Claude"}:</strong> {entry.text}</p>)}
        </div>}
      </section>
    </div>
  </section>;
}

/** The exact change to the user's Claude Code settings, shown before anything is written (D127). Consent is bound to this preview's digest. */
export function HookConsentDialog({ preview, reason, busy, error, confirm, close }: { preview: ExternalHooksPreview; reason?: string; busy: boolean; error: string; confirm: () => void; close: () => void }) {
  const install = preview.action === "install";
  return <ModalDialog label={install ? "Install the Claude Code hook" : "Remove the Claude Code hook"} className="hook-consent" busy={busy} close={close}>
    <h2>{install ? "Install the Claude Code hook" : "Remove the Claude Code hook"}</h2>
    {reason && <p>{reason}</p>}
    <p>{hookChangeSummary(preview)}</p>
    <dl className="facts"><dt>File</dt><dd className="path">{preview.settingsPath}</dd>
      {install && <><dt>Events</dt><dd>{preview.events.join(", ")}</dd><dt>Listens on</dt><dd>127.0.0.1:{preview.port}</dd></>}</dl>
    {preview.warnings.map((warning, index) => <Alert key={index} as="p" tone="warning">{warning}</Alert>)}
    {preview.diff ? <UnifiedDiff text={preview.diff} label="Exact change to your Claude Code settings" /> : <p className="fine-print">There is nothing to write.</p>}
    <p className="fine-print">This is your file. If it changes before you confirm, Moguri writes nothing and shows the new change. The diff holds the listener's token, so it is shown only here.</p>
    {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}
    <div className="button-row"><button type="button" className="primary" disabled={busy} onClick={confirm}>{busy ? "Writing…" : install ? "Install this hook" : "Remove this hook"}</button>
      <button type="button" disabled={busy} onClick={close}>Cancel</button></div>
  </ModalDialog>;
}

/** Settings: the switch, what runs, and the hook with its consent. Turning the switch off removes the hook first. */
export function ExternalSessionsSettings({ sdk, snapshot, disabled }: { sdk: MoguriSdk; snapshot: Snapshot; disabled: boolean }) {
  const enabled = externalSessionsEnabled(snapshot.settings.values), installed = snapshot.external?.hooks?.installed === true, { status, error: statusError } = useExternalStatus(sdk, snapshot);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [consent, setConsent] = useState<{ preview: ExternalHooksPreview; turnOff: boolean } | null>(null), [consentError, setConsentError] = useState("");
  const setEnabled = async (value: boolean) => {
    const settings = sdk.settings.get();
    if (!settings) throw new Error("Settings are not loaded yet. Nothing was changed.");
    await sdk.settings.update({ ...settings.values, externalSessions: { ...settings.values.externalSessions, enabled: value } }, settings.revision);
  };
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true); setError("");
    try { await action(); } catch (problem) { const text = failure(problem, "Nothing was changed."); console.error("External sessions setting:", text); setError(text); }
    finally { setBusy(false); }
  };
  const review = (action: "install" | "remove", turnOff = false) => run(async () => { setConsentError(""); setConsent({ preview: await sdk.external.hooks.preview(action), turnOff }); });
  const confirm = async () => {
    if (!consent) return;
    setBusy(true); setConsentError("");
    try {
      await (consent.preview.action === "install" ? sdk.external.hooks.install(consent.preview.digest) : sdk.external.hooks.remove(consent.preview.digest));
      if (consent.turnOff) await setEnabled(false);
      setConsent(null);
    } catch (problem) {
      const text = failure(problem, "Nothing was written.");
      console.error("Claude Code hook:", text); setConsentError(text);
      // A file that changed since the preview is refused: show the change as it would be now.
      try { setConsent({ preview: await sdk.external.hooks.preview(consent.preview.action), turnOff: consent.turnOff }); } catch (again) { console.error("Claude Code hook preview:", failure(again, "unknown")); }
    } finally { setBusy(false); }
  };
  return <section className="external-settings" aria-label="Claude Code sessions outside Moguri">
    <h3>Claude Code sessions outside Moguri</h3>
    <label className="check-setting"><input type="checkbox" role="switch" aria-label="Watch Claude Code sessions started outside Moguri" checked={enabled} disabled={disabled || busy}
      onChange={(event) => { if (event.target.checked) void run(() => setEnabled(true)); else if (installed) void review("remove", true); else void run(() => setEnabled(false)); }} />Watch Claude Code sessions started outside Moguri</label>
    <p className="fine-print">Off by default. On, Moguri runs <code>claude agents --json --all</code> to list the Claude Code sessions on this computer and shows them in the sidebar. {EXTERNAL_UNMETERED_NOTICE}</p>
    <p className="fine-print" role="status" aria-label="External sessions status">{status ? externalStatusText(status) : statusError || "Reading the status…"}</p>
    {enabled && <>
      <p className="fine-print">Live activity, answering permission requests and notes need one hook in your Claude Code settings. Moguri shows the exact change first, writes only what you confirm, and removes only what it wrote. Turning the switch off removes the hook.</p>
      <div className="button-row">{installed ? <button type="button" disabled={disabled || busy} onClick={() => void review("remove")}>Remove the hook…</button> :
        <button type="button" disabled={disabled || busy} onClick={() => void review("install")}>Review and install the hook…</button>}</div>
    </>}
    {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}
    {consent && <HookConsentDialog preview={consent.preview} busy={busy} error={consentError} confirm={() => void confirm()} close={() => setConsent(null)}
      reason={consent.turnOff ? "Turning this off removes Moguri's hook from your Claude Code settings first. Cancel keeps both as they are." : undefined} />}
  </section>;
}
