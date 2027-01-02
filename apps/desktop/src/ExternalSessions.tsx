import { useEffect, useState } from "react";
import { EXTERNAL_AGENT_LABELS, EXTERNAL_AGENTS, EXTERNAL_UNMETERED_NOTICE, externalApprovalStatusLabel, externalKindLabel, externalSessionsEnabled, externalStateLabel,
  type ExternalAgent, type ExternalApproval, type ExternalHooksPreview, type ExternalSession, type ExternalStatus, type MoguriSdk, type Snapshot } from "@moguri-dev/sdk";
import { Alert } from "./Alert.tsx";
import { ALL_EXTERNAL_FILTER, DEFAULT_EXTERNAL_FILTER, filterExternalSessions } from "./external-filters.ts";
import { ExternalQuestionCard } from "./ExternalQuestionCard.tsx";
import { ExternalSessionControls } from "./ExternalSessionControls.tsx";
import { Icon } from "./Icon.tsx";
import { ModalDialog } from "./ModalDialog.tsx";
import { ProviderLogo } from "./ProviderLogo.tsx";
import { StartExternalSession } from "./StartExternalSession.tsx";
import { UnifiedDiff } from "./UnifiedDiff.tsx";
import { approvalCountdown, approvalSecondsLeft, EXTERNAL_APPROVAL_RULE, externalStatusText, externalTitle, hookChangeSummary, waitingExternal } from "./external-sessions.ts";

export const externalFailure = (error: unknown, fallback: string) => error instanceof Error ? error.message : fallback;

/** The watcher, listener and hook as the service sees them, read again when the snapshot's external part changes. */
export function useExternalStatus(sdk: MoguriSdk, snapshot: Snapshot): { status: ExternalStatus | null; error: string } {
  const [status, setStatus] = useState<ExternalStatus | null>(null), [error, setError] = useState("");
  const enabled = externalSessionsEnabled(snapshot.settings.values), record = snapshot.external?.hooks, hooks = record ? `${record.revision}:${record.installed}:${record.at}` : "", watch = snapshot.external?.watch?.status ?? "";
  useEffect(() => {
    let current = true;
    sdk.external.status().then((value) => { if (current) { setStatus(value); setError(""); } })
      .catch((problem: unknown) => { const text = externalFailure(problem, "The external session status could not be read."); console.error("External sessions:", text); if (current) setError(text); });
    return () => { current = false; };
  }, [sdk, enabled, hooks, watch]);
  return { status, error };
}

/** Whether an update of Moguri added something to the hook that the installed one lacks. Only the user can install it again. */
export function useHookOutdated(sdk: MoguriSdk, snapshot: Snapshot): boolean {
  const record = snapshot.external?.hooks, installed = externalSessionsEnabled(snapshot.settings.values) && record?.installed ? record.revision : null, [outdated, setOutdated] = useState(false);
  useEffect(() => {
    let current = true;
    setOutdated(false);
    if (installed !== null) sdk.external.hooks.preview("install").then((preview) => { if (current) setOutdated(preview.changes); })
      .catch((problem: unknown) => console.error("Claude Code hook check:", externalFailure(problem, "unknown")));
    return () => { current = false; };
  }, [sdk, installed]);
  return outdated;
}

/** Redraws once a second while something counts down. */
function useSeconds(active: boolean): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { if (!active) return; const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, [active]);
  return now;
}

/** One request of a Claude Code session, with the user's own answer (D127). The view and the Inbox show the same card. Questions get a question box. */
export function ExternalApprovalCard({ sdk, approval, session, open }: { sdk: MoguriSdk; approval: ExternalApproval; session: ExternalSession | null; open?: () => void }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), waiting = approval.status === "waiting", now = useSeconds(waiting);
  const answer = async (allow: boolean) => {
    setBusy(true); setError("");
    try { await sdk.external.respond(approval.id, allow); }
    catch (problem) { const text = externalFailure(problem, "The answer was not delivered."); console.error("External approval:", text); setError(text); }
    finally { setBusy(false); }
  };
  const status = waiting ? approvalCountdown(approvalSecondsLeft(approval, now)) : externalApprovalStatusLabel(approval);
  if (approval.questions) return <ExternalQuestionCard sdk={sdk} approval={approval} questions={approval.questions} session={session} status={status} open={open} />;
  return <section className="approval external-approval" aria-label={`Permission request from ${externalTitle(session)}`} data-approval-status={approval.status}><div className="approval-body">
    <div className="approval-heading"><span className="attention-dot" /><strong>Claude Code asks to use {approval.tool}</strong><span>{externalTitle(session)}</span></div>
    {approval.preview ? <pre className="external-preview" tabIndex={0}>{approval.preview}</pre> : <p className="fine-print">Claude Code sent no preview of this call.</p>}
    {session && <p className="fine-print path">Working directory: {session.cwd}</p>}
    <p className="fine-print">{EXTERNAL_APPROVAL_RULE} {status}</p>
    {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}
  </div>
  {waiting && <div className="approval-footer"><div className="approval-actions">
    {open && <button type="button" disabled={busy} onClick={open}>Open session</button>}
    <button type="button" disabled={busy} onClick={() => void answer(false)}>Deny</button>
    <button type="button" className="primary" disabled={busy} onClick={() => void answer(true)}>Allow this call</button></div></div>}
  </section>;
}

/** Waiting external permission requests and questions, for the top of the Inbox. They are live requests, not Inbox entries: they have no read state. */
export function ExternalApprovalsInbox({ sdk, snapshot, open }: { sdk: MoguriSdk; snapshot: Snapshot; open: (id: string) => void }) {
  const waiting = waitingExternal(snapshot);
  if (!waiting.length) return null;
  return <section className="external-inbox" aria-label="Claude Code requests">
    <h2>Claude Code is waiting for you ({waiting.length})</h2>
    {waiting.map(({ approval, session }) => <ExternalApprovalCard key={approval.id} sdk={sdk} approval={approval} session={session} open={session ? () => open(session.id) : undefined} />)}
  </section>;
}

/** The sidebar group of Claude Code sessions started outside Moguri. Hidden while the feature is off and nothing is listed. */
export function ExternalSessionsGroup({ sdk, snapshot, selectedId, open }: { sdk: MoguriSdk; snapshot: Snapshot; selectedId: string | null; open: (id: string) => void }) {
  const [filter, setFilter] = useState(DEFAULT_EXTERNAL_FILTER), [starting, setStarting] = useState(false), [started, setStarted] = useState("");
  const listed = (snapshot.external?.sessions ?? []).filter((session) => session.state !== "gone" && !session.adoptedSessionId);
  if (!externalSessionsEnabled(snapshot.settings.values) && !listed.length) return null;
  const waiting = new Set(waitingExternal(snapshot).map((entry) => entry.approval.externalSessionId));
  const sessions = filterExternalSessions(listed, filter, waiting), hidden = listed.length - sessions.length;
  return <section className="project-group external-sessions" aria-label="External sessions">
    <header className="project-row"><span className="project-name"><Icon name="External" /><span className="project-label">External sessions</span></span>
      {externalSessionsEnabled(snapshot.settings.values) && <button type="button" className="icon-button" aria-label="New Claude Code session" title={snapshot.projects.length ? "New Claude Code session" : "Add a project first"} disabled={!snapshot.projects.length} onClick={() => { setStarted(""); setStarting(true); }}><Icon name="Plus" /></button>}</header>
    {starting && <StartExternalSession sdk={sdk} projects={snapshot.projects} close={() => setStarting(false)} started={(id) => { if (id) open(id); else setStarted("Claude Code started the session. It appears here in a moment."); }} />}
    {started && <p className="nav-empty nav-empty-nested" role="status">{started}</p>}
    {listed.length > 0 && <ExternalSessionControls filter={filter} change={setFilter} />}
    {!listed.length && <p className="nav-empty nav-empty-nested">No Claude Code session is running outside Moguri.</p>}
    {sessions.map((session) => <div className="session-row" key={session.id}>
      <button type="button" className={`session-link ${selectedId === session.id ? "selected" : ""}`.trim()} data-external-session-id={session.id} aria-current={selectedId === session.id ? "page" : undefined} data-external-state={session.state} onClick={() => open(session.id)}>
        <span className="status-dot session-status-dot" data-session-state={waiting.has(session.id) || session.state === "waiting" ? "approval" : session.state === "working" ? "running" : session.state === "failed" ? "failed" : "idle"} aria-hidden="true" />
        <ProviderLogo logo="claude" />
        <span className="session-link-text"><span>{externalTitle(session)}</span>
          <small className="session-location">{externalKindLabel(session)}, {externalStateLabel(session.state).toLowerCase()}</small>
          {waiting.has(session.id) && <small title="A request waits for your answer">Needs your answer</small>}</span>
      </button></div>)}
    {hidden > 0 && <p className="nav-empty nav-empty-nested external-hidden" role="status">{sessions.length ? `${hidden} more hidden by search or filters.` : "No external session matches."}{" "}
      <button type="button" className="quiet" aria-label="Show all external sessions" onClick={() => setFilter({ ...ALL_EXTERNAL_FILTER, order: filter.order })}>Show all</button></p>}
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
  const enabled = externalSessionsEnabled(snapshot.settings.values), installed = snapshot.external?.hooks?.installed === true, { status, error: statusError } = useExternalStatus(sdk, snapshot), outdated = useHookOutdated(sdk, snapshot);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [consent, setConsent] = useState<{ preview: ExternalHooksPreview; turnOff: boolean } | null>(null), [consentError, setConsentError] = useState("");
  const setEnabled = async (value: boolean) => {
    const settings = sdk.settings.get();
    if (!settings) throw new Error("Settings are not loaded yet. Nothing was changed.");
    await sdk.settings.update({ ...settings.values, externalSessions: { ...settings.values.externalSessions, enabled: value } }, settings.revision);
  };
  const followed = snapshot.settings.values.externalSessions?.followAgents ?? [];
  const followAll = async (agent: ExternalAgent, value: boolean) => {
    const settings = sdk.settings.get();
    if (!settings?.values.externalSessions) throw new Error("Settings are not loaded yet. Nothing was changed.");
    const { followAgents = [], ...rest } = settings.values.externalSessions, agents = value ? [...new Set([...followAgents, agent])] : followAgents.filter((entry) => entry !== agent);
    await sdk.settings.update({ ...settings.values, externalSessions: { ...rest, ...(agents.length ? { followAgents: agents } : {}) } }, settings.revision);
  };
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true); setError("");
    try { await action(); } catch (problem) { const text = externalFailure(problem, "Nothing was changed."); console.error("External sessions setting:", text); setError(text); }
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
      const text = externalFailure(problem, "Nothing was written.");
      console.error("Claude Code hook:", text); setConsentError(text);
      // A file that changed since the preview is refused: show the change as it would be now.
      try { setConsent({ preview: await sdk.external.hooks.preview(consent.preview.action), turnOff: consent.turnOff }); } catch (again) { console.error("Claude Code hook preview:", externalFailure(again, "unknown")); }
    } finally { setBusy(false); }
  };
  return <section className="external-settings" aria-label="Claude Code sessions outside Moguri">
    <h3>Claude Code sessions outside Moguri</h3>
    <label className="check-setting"><input type="checkbox" role="switch" aria-label="Watch Claude Code sessions started outside Moguri" checked={enabled} disabled={disabled || busy}
      onChange={(event) => { if (event.target.checked) void run(() => setEnabled(true)); else if (installed) void review("remove", true); else void run(() => setEnabled(false)); }} />Watch Claude Code sessions started outside Moguri</label>
    <p className="fine-print">Off by default. On, Moguri runs <code>claude agents --json --all</code> to list the Claude Code sessions on this computer and shows them in the sidebar. {EXTERNAL_UNMETERED_NOTICE}</p>
    <p className="fine-print" role="status" aria-label="External sessions status">{status ? externalStatusText(status) : statusError || "Reading the status…"}</p>
    {enabled && <>
      <p className="fine-print">Live activity, answering permission requests and questions, and messages need one hook in your Claude Code settings. Moguri shows the exact change first, writes only what you confirm, and removes only what it wrote. Turning the switch off removes the hook.</p>
      {outdated && <p className="fine-print" role="status" aria-label="Hook update">The installed hook is missing a part of this Moguri version. Without it, a message can't wake an idle session.</p>}
      <div className="button-row">{outdated && <button type="button" className="primary" disabled={disabled || busy} onClick={() => void review("install")}>Review and update the hook…</button>}
        {installed ? <button type="button" disabled={disabled || busy} onClick={() => void review("remove")}>Remove the hook…</button> :
        <button type="button" disabled={disabled || busy} onClick={() => void review("install")}>Review and install the hook…</button>}</div>
      {EXTERNAL_AGENTS.map((agent) => <label className="check-setting" key={agent}><input type="checkbox" role="switch" aria-label={`Notify my phone about all ${EXTERNAL_AGENT_LABELS[agent]} sessions`} checked={followed.includes(agent)} disabled={disabled || busy}
        onChange={(event) => { const value = event.target.checked; void run(() => followAll(agent, value)); }} />Notify my phone about all {EXTERNAL_AGENT_LABELS[agent]} sessions</label>)}
      <p className="fine-print">Off by default. A paired phone is told when a session needs you, finishes or fails. To choose one session instead, open it and use Follow. Your choice for one session wins over this switch.</p>
    </>}
    {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}
    {consent && <HookConsentDialog preview={consent.preview} busy={busy} error={consentError} confirm={() => void confirm()} close={() => setConsent(null)}
      reason={consent.turnOff ? "Turning this off removes Moguri's hook from your Claude Code settings first. Cancel keeps both as they are." : undefined} />}
  </section>;
}
