import { Fragment, lazy, memo, Suspense, useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { EXTERNAL_UNMETERED_NOTICE, externalApprovalStatusLabel, externalFollowed, externalKindLabel, externalMessageEffect, externalMessageHint, externalStateLabel, externalStatusLine,
  type ExternalActionAvailability, type ExternalActivity, type ExternalChatFeed, type ExternalChatTurn, type ExternalSession, type MoguriSdk, type SessionPanel, type Snapshot } from "@moguri-dev/sdk";
import { Alert } from "./Alert.tsx";
import { ActivityRow, CurrentActivity, TurnActions } from "./ChatActivity.tsx";
import { chatSubmission } from "./ChatComposer.tsx";
import { ConversationNavigation } from "./ConversationNavigation.tsx";
import { CopyButton } from "./CopyButton.tsx";
import { ExternalApprovalCard, externalFailure, useExternalStatus, useHookOutdated } from "./ExternalSessions.tsx";
import { TimelineJumps, useFollowScroll } from "./FollowScroll.tsx";
import { Icon } from "./Icon.tsx";
import { ProviderLogo } from "./ProviderLogo.tsx";
import { ChangesView, FilesView } from "./SessionPanels.tsx";
import { StatusBadge } from "./StatusBadge.tsx";
import { Tooltip } from "./Tooltip.tsx";
import { GithubCardView } from "./GithubCard.tsx";
import { externalActivity, externalCommands, externalNavigation, externalResponse, externalTurnInfo, externalUsage } from "./external-chat.ts";
import { externalTitle } from "./external-sessions.ts";
import { dayTime, MessageTime } from "./times.tsx";
const HarnessCommands = lazy(() => import("./AgentTerminal.tsx").then((module) => ({ default: module.HarnessCommands })));
const RichMessage = lazy(() => import("./RichMessage.tsx"));

const LOST: ExternalActionAvailability = { available: false, reason: "This session is no longer listed." };
const useFeed = (feed: ExternalChatFeed) => useSyncExternalStore(feed.subscribe, feed.getState, feed.getState);
const externalSession = (snapshot: Snapshot, id: string): ExternalSession | null => snapshot.external?.sessions.find((entry) => entry.id === id) ?? null;
const working = (session: ExternalSession | null) => session?.state === "working" || session?.state === "waiting";
/** Text typed for a session stays while the app runs, so looking at another chat does not lose it. */
const drafts = new Map<string, string>();

const images = (count: number) => count ? <p className="fine-print">{count} image{count === 1 ? "" : "s"}, shown in Claude Code only</p> : null;
const ExternalTurn = memo(function ExternalTurn({ sdk, sessionId, turn, running, contextTokens, openLink }: { sdk: MoguriSdk; sessionId: string; turn: ExternalChatTurn; running: boolean; contextTokens: number | null; openLink: (href: string) => void }) {
  const rich = (text: string) => <div className="markdown"><Suspense fallback={<p>{text}</p>}><RichMessage text={text} openLink={openLink} loadMedia={null} /></Suspense></div>;
  const response = externalResponse(turn), entries = turn.parts.map((part, index) => part.kind === "tool" || part.kind === "thought" ? externalActivity(sessionId, turn.id, part, index) : null);
  return <div className="conversation-turn" data-turn-id={turn.id}>
    {turn.prompt && (turn.prompt.automatic ? <article className="message notice info" aria-label="Automatic message"><header><strong>Claude Code</strong>{turn.prompt.at && <MessageTime at={turn.prompt.at} />}</header>{rich(turn.prompt.text)}</article> :
      <article className="message user" aria-label="User prompt" data-conversation-anchor={`prompt-${turn.id}`} tabIndex={-1}>
        <header><strong>You</strong>{turn.prompt.at && <MessageTime at={turn.prompt.at} />}<CopyButton className="message-copy" title="Copy message" label={`Copy sent prompt ${turn.id}`} text={turn.prompt.text} /></header>
        {turn.prompt.text && rich(turn.prompt.text)}{images(turn.prompt.images)}
      </article>)}
    <section className="response-turn" aria-label="Assistant response">
      {turn.parts.map((part, index) => <Fragment key={part.id}>{part.kind === "text" ? <article className="message assistant">
        <header><strong>Claude</strong>{part.at && <MessageTime at={part.at} />}<CopyButton className="message-copy" title="Copy message" label={`Copy message ${part.id}`} text={part.text} /></header>{rich(part.text)}</article> :
        part.kind === "user" ? <article className="message user" aria-label="Message sent while Claude worked"><header><strong>You</strong>{part.at && <MessageTime at={part.at} />}<span className="queue-delivery">Sent while Claude worked</span></header>
          {part.text && rich(part.text)}{images(part.images)}</article> :
        <ActivityRow sdk={sdk} entry={entries[index]!} version={0} local={part.kind === "tool" ? { arguments: part.arguments, output: part.result, clipped: part.clipped } : { arguments: "", output: part.text, clipped: false }} />}</Fragment>)}
      {running ? <CurrentActivity generating entries={entries.flatMap((entry) => entry?.status === "running" ? [entry] : [])} /> :
        turn.parts.length > 0 && <TurnActions sdk={sdk} sessionId={sessionId} turnId={turn.id} info={externalTurnInfo(sessionId, turn, contextTokens)} canCopy={Boolean(response)} copyText={response} />}
    </section>
  </div>;
});

/** An external Claude Code session drawn as a chat (D108). Moguri reads its transcript; only the answers and steering the SDK allows go back. */
export function ExternalChatView({ sdk, snapshot, feed, toggleNavigation, chooseSession, openSettings, modal }: {
  sdk: MoguriSdk; snapshot: Snapshot; feed: ExternalChatFeed; toggleNavigation: () => void; chooseSession: (id: string) => Promise<void>; openSettings: () => void; modal: (open: boolean) => void;
}) {
  const { id } = feed, session = externalSession(snapshot, id), { status } = useExternalStatus(sdk, snapshot), outdated = useHookOutdated(sdk, snapshot), { chat, error: readError, loading, loadingEarlier } = useFeed(feed);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState("");
  const turns = chat?.turns ?? [], live = working(session), last = turns.at(-1);
  // The service watches the state; the transcript usually has something new when it changes.
  useEffect(() => { void feed.refresh(); }, [feed, session?.state, session?.lastActivityAt]);
  const view = useFollowScroll(id, JSON.stringify([turns.length, last?.parts.length, last?.finishedAt]));
  const navigation = useMemo(() => externalNavigation(sdk.profileId, id, turns), [sdk.profileId, id, chat]);
  const openLink = useCallback((href: string) => void window.moguri.openExternal(href).catch((problem: unknown) => setError(externalFailure(problem, "The link could not be opened."))), []);
  const actions = session ? sdk.external.actions(id, status ? { status } : undefined) : null;
  const can = (name: "adopt" | "note" | "prompt" | "respond" | "stop"): ExternalActionAvailability => actions?.[name] ?? LOST;
  const act = async (action: () => Promise<unknown>, done = ""): Promise<boolean> => {
    setBusy(true); setError(""); setNotice("");
    try { await action(); setNotice(done); return true; }
    catch (problem) { const text = externalFailure(problem, "Nothing was changed."); console.error("External session:", text); setError(text); return false; }
    finally { setBusy(false); }
  };
  const waiting = (snapshot.external?.approvals ?? []).filter((approval) => approval.externalSessionId === id && approval.status === "waiting");
  const problem = (snapshot.external?.actions ?? []).findLast((action) => action.externalSessionId === id);
  const name = externalTitle(session), followed = session !== null && externalFollowed(session, snapshot.settings.values);
  return <>
    <header className="session-header" data-external-session-id={id}>
      <button className="icon-button nav-toggle" aria-label="Toggle projects" onClick={toggleNavigation}><Icon name="Files" /></button>
      <ProviderLogo logo="claude" />
      <div className="session-heading"><h1 tabIndex={-1}>{name}</h1><span>{session ? `${externalKindLabel(session)}, ${externalStateLabel(session.state).toLowerCase()}` : "No longer listed"}</span></div>
      <div className="session-header-actions">
        {session && <button type="button" aria-pressed={followed} disabled={busy} title={followed ? "Your phone is told when this session needs you, finishes or fails. Press to stop." : "Tells your paired phone when this session needs you, finishes or fails."}
          onClick={() => void act(() => sdk.external.follow(id, !followed), followed ? "Your phone is no longer told about this session." : "Your phone is told about this session.")}>{followed ? "Following" : "Follow"}</button>}
        <button type="button" disabled={busy || !can("adopt").available} title={can("adopt").reason ?? "Starts a Moguri chat from a copy of this conversation. The Claude Code session keeps its own history."}
          onClick={() => void act(async () => { const result = await sdk.external.adopt(id); if (result.id) await chooseSession(result.id); })}>Take over into a Moguri chat</button>
      </div>
    </header>
    <div className="conversation-history">
      <TimelineJumps first={(view.pastStart || chat?.nextBefore != null) && navigation.length > 0} away={view.away} unseen={view.unseen} toFirst={view.toStart} toEnd={view.toEnd} />
      <div ref={view.scroll} className={`timeline${turns.length ? "" : " timeline-empty"}`} role="log" aria-label={`Transcript of ${name}`} tabIndex={-1} onScroll={view.onScroll}><div ref={view.content} className="timeline-content">
        {chat?.nextBefore != null && <button className="load-history" disabled={loadingEarlier} onClick={() => { view.stopFollowing(); void feed.loadEarlier(); }}>{loadingEarlier ? "Loading earlier messages…" : "Show earlier messages"}</button>}
        {readError && <Alert as="p" className="inline-error" role="alert">{readError}</Alert>}
        {!turns.length && !readError && <div className="session-empty"><p role="status">{loading ? "Reading Claude Code's transcript…" : "This session has no messages yet."}</p></div>}
        {turns.map((turn) => <ExternalTurn key={turn.id} sdk={sdk} sessionId={id} turn={turn} running={live && turn === last} contextTokens={turn === last ? chat!.contextTokens : null} openLink={openLink} />)}
      </div></div>
      {navigation.length > 0 && <ConversationNavigation entries={navigation} viewport={view.scroll} renderedFrom={0} label="Conversation turns" modal={modal} onNavigate={view.stopFollowing} />}
    </div>
    {waiting.map((approval) => <ExternalApprovalCard key={approval.id} sdk={sdk} approval={approval} session={session} />)}
    {session && session.notes.length > 0 && <section className="queue" aria-label="Waiting messages">{session.notes.map((note, index) => <article className="message user queued-prompt" key={note.id} aria-label={`Waiting message ${index + 1}`}>
      <header><strong>You</strong><span className="queue-delivery">{session ? externalMessageHint({ ...session, background: false }) : "Waiting"}</span>
        <div className="queue-actions"><CopyButton label={`Copy waiting message ${index + 1}`} title="Copy" text={note.text} />
          <Tooltip content="Withdraw"><button type="button" className="icon-button" aria-label={`Withdraw waiting message ${index + 1}`} disabled={busy} onClick={() => void act(() => sdk.external.withdrawNote(note.id), "The message was withdrawn.")}><Icon name="Trash" /></button></Tooltip></div></header>
      <div className="queued-prompt-body"><span className="queue-text">{note.text}</span></div></article>)}</section>}
    {error && <Alert as="p" className="inline-error external-line" role="alert">{error}</Alert>}
    {problem?.diagnostic && <p className="fine-print external-line">{problem.kind === "prompt" ? "Prompt" : "Stop"}: {problem.diagnostic}</p>}
    {session && !snapshot.external?.hooks?.installed && <p className="fine-print external-line" role="status">The hook is not installed, so Moguri can't answer this session's permission requests and questions or send it messages. <button type="button" className="quiet" onClick={openSettings}>Open its setting</button></p>}
    {session && outdated && <p className="fine-print external-line" role="status">The installed hook is from an older Moguri and can't wake an idle session. <button type="button" className="quiet" onClick={openSettings}>Update it in Settings</button></p>}
    <ExternalComposer key={id} id={id} busy={busy} prompt={can("prompt")} note={can("note")} stop={can("stop")} live={live} ended={!session?.background} hint={session ? externalMessageHint({ ...session, background: false }) : ""} status={notice}
      send={(text, how) => how === "prompt" ? act(() => sdk.external.prompt(id, text), "The prompt was sent to Claude Code.") : act(() => sdk.external.note(id, text), session && externalMessageEffect(session) === "wait" ? "The message is waiting for this session." : "The message was sent.")}
      stopNow={() => void act(() => sdk.external.stop(id), "Claude Code was asked to stop this session.")} />
  </>;
}

/** The chat's one input: a new prompt where Claude Code takes one, else a message that wakes the session or steers its running turn. */
function ExternalComposer({ id, busy, prompt, note, stop, live, ended, hint, status, send, stopNow }: {
  id: string; busy: boolean; prompt: ExternalActionAvailability; note: ExternalActionAvailability; stop: ExternalActionAvailability; live: boolean; ended: boolean; hint: string; status: string;
  send: (text: string, how: "prompt" | "note") => Promise<boolean>; stopNow: () => void;
}) {
  const [text, setText] = useState(() => drafts.get(id) ?? ""), 
    // A prompt to a session that still works can continue in a copy, so the message goes through the hook there.
    how = note.available && (live || !prompt.available) ? "note" : prompt.available ? "prompt" : null;
  const edit = (value: string) => { setText(value); if (value) drafts.set(id, value); else drafts.delete(id); };
  const submit = () => { const value = text.trim(); if (value && how && !busy) void send(value, how).then((sent) => { if (sent) edit(""); }); };
  const label = how === "prompt" ? "Send prompt" : "Send message";
  return <form className="composer compact-composer" aria-label="Message to Claude Code" onSubmit={(event) => { event.preventDefault(); submit(); }}>
    <div className="composer-input"><textarea aria-label="Message to Claude Code" value={text} disabled={!how} onChange={(event) => edit(event.target.value)} onKeyDown={(event) => { if (chatSubmission(event)) submit(); }}
      placeholder={how === "prompt" ? ended ? "Continue this ended session in the background" : "Send a new prompt to this background session" :
        how === "note" ? hint : note.reason ?? prompt.reason ?? undefined} /></div>
    <div className="composer-toolbar">
      <div className="composer-leading"><p className="fine-print">{EXTERNAL_UNMETERED_NOTICE}</p></div>
      <div className="composer-trailing"><div className="composer-send-group">
        {live && <button type="button" className="icon-button composer-send composer-stop" aria-label="Stop session" title={stop.reason ?? "Ask Claude Code to stop this session"} disabled={busy || !stop.available} onClick={stopNow}><Icon name="Stop" /></button>}
        <button type="submit" className="primary icon-button composer-send" aria-label={label} title={label} disabled={busy || !how || !text.trim()}><Icon name="Send" /></button>
      </div></div>
      <span className="sr-only" role="status" aria-label="External session status">{status}</span>
    </div>
  </form>;
}

const activityLabel: Record<ExternalActivity["kind"], string> = { session_start: "Session started", prompt: "Prompt", tool: "Tool", permission: "Permission request", notification: "Notification", stop: "Stopped", session_end: "Session ended" };
const count = (value: number) => value.toLocaleString();

/** The right sidebar of an external session: the panels of a normal chat that can be filled from its transcript and folder. */
export function ExternalPanel({ panel, sdk, snapshot, feed }: { panel: SessionPanel; sdk: MoguriSdk; snapshot: Snapshot; feed: ExternalChatFeed }) {
  const { id } = feed, session = externalSession(snapshot, id), { chat } = useFeed(feed), projectId = session?.projectId ?? null;
  if (!session) return <p className="fine-print" role="status">This Claude Code session is no longer listed.</p>;
  if (panel === "Files") return <FilesView label="Session folder files" source={{ key: id, list: (path) => sdk.external.files(id, path), read: (path) => sdk.external.file(id, path), projectId, loading: "Loading from the session's folder..." }}
    note="Read-only view of the session's folder. Protected paths, symlinks and denied folders stay excluded." />;
  if (panel === "Terminal") {
    const commands = externalCommands(chat?.turns ?? []);
    return commands.length ? <Suspense fallback={<p role="status">Loading Ghostty...</p>}><HarnessCommands scope={JSON.stringify([sdk.profileId, "external", id])} commands={commands} active
      note="Read-only. Claude Code ran these commands outside Moguri; there is no keyboard input here." /></Suspense> :
      <p className="fine-print">Claude Code ran no command in the part of the transcript that is loaded.</p>;
  }
  if (panel === "Code change") return <>
    {chat && chat.pullRequests.length > 0 && <section aria-label="Pull requests"><h2>Pull requests</h2>{chat.pullRequests.map((url) => <GithubCardView key={url} sdk={sdk} url={url} full />)}</section>}
    <ChangesView label="Session folder changes" source={{ key: JSON.stringify([sdk.profileId, "external", id]), read: () => sdk.external.git(id), live: working(session), projectId, loading: "Loading changes from the session's folder..." }} /></>;
  if (panel === "Plan") {
    const tasks = chat?.tasks ?? [], done = tasks.filter((task) => task.status === "done").length;
    return <section className="task-plan" aria-label="Claude's task list">{!tasks.length ? <p className="fine-print">Claude wrote no task list in the part of the transcript that is loaded.</p> : <>
      <ol className="task-plan-steps">{tasks.map((task, index) => <li key={index} data-status={task.status}><input type="checkbox" checked={task.status === "done"} disabled aria-label={task.text} /><span>{task.text}</span>{task.status === "in_progress" && <small>In progress</small>}</li>)}</ol>
      <p className="fine-print">{done} of {tasks.length} done, as Claude Code last wrote them.</p></>}</section>;
  }
  return <ExternalInsights sdk={sdk} snapshot={snapshot} session={session} feed={feed} />;
}
function ExternalInsights({ sdk, snapshot, session, feed }: { sdk: MoguriSdk; snapshot: Snapshot; session: ExternalSession; feed: ExternalChatFeed }) {
  const { chat } = useFeed(feed), { id } = session, [activity, setActivity] = useState<ExternalActivity[]>([]), seen = session.lastActivityAt ?? session.lastSeenAt;
  useEffect(() => {
    let current = true;
    sdk.external.activity(id, 50).then((entries) => { if (current) setActivity(entries); })
      .catch((problem: unknown) => console.error("External session activity:", externalFailure(problem, "unknown")));
    return () => { current = false; };
  }, [sdk, id, seen]);
  const usage = externalUsage(chat?.turns ?? []), models = [...new Set((chat?.turns ?? []).flatMap((turn) => turn.models))], project = snapshot.projects.find((entry) => entry.id === session.projectId);
  const answered = (snapshot.external?.approvals ?? []).filter((approval) => approval.externalSessionId === id && approval.status !== "waiting").slice(0, 5);
  return <>
    <h2>Session</h2>
    <dl className="facts"><dt>Status</dt><dd>{externalStatusLine(session)}</dd><dt>Kind</dt><dd>{externalKindLabel(session)}</dd><dt>Model</dt><dd>{models.join(", ") || "Not observed"}</dd>
      {project && <><dt>Project</dt><dd>{project.name}</dd></>}<dt>Folder</dt><dd className="path">{session.cwd}</dd>{chat?.branch && <><dt>Branch</dt><dd className="path">{chat.branch}</dd></>}
      {session.startedAt && <><dt>Started</dt><dd>{dayTime(session.startedAt)}</dd></>}</dl>
    <h2>Usage</h2>
    {usage ? <dl className="facts"><dt>Model calls</dt><dd>{count(usage.calls)}</dd><dt>Input tokens</dt><dd>{count(usage.inputTokens)} <small>({count(usage.cacheReadTokens)} cached)</small></dd><dt>Output tokens</dt><dd>{count(usage.outputTokens)}</dd>
      {chat?.contextTokens != null && <><dt>Context</dt><dd>~{count(chat.contextTokens)} tokens</dd></>}</dl> : <p className="fine-print">No usage was read yet.</p>}
    <p className="fine-print">{chat?.nextBefore != null ? "Counts the part of the transcript that is loaded, not the whole session. " : ""}{EXTERNAL_UNMETERED_NOTICE}</p>
    <h2>Recent activity</h2>
    {!activity.length && <p className="fine-print">No activity was recorded for this session.{snapshot.external?.hooks?.installed ? "" : " It needs the hook."}</p>}
    <ol className="external-activity">{activity.map((entry) => <li key={entry.id} data-outcome={entry.outcome ?? undefined}><time dateTime={entry.at}>{dayTime(entry.at)}</time>{" "}
      <strong>{activityLabel[entry.kind]}{entry.tool ? ` ${entry.tool}` : ""}</strong>{entry.outcome === "failed" && <StatusBadge status={{ label: "Failed", tone: "failed" }} />}{entry.preview ? ` ${entry.preview}` : ""}</li>)}</ol>
    {answered.length > 0 && <ul className="fine-print" aria-label="Answered permission requests">{answered.map((approval) => <li key={approval.id}>{approval.tool}: {externalApprovalStatusLabel(approval)}</li>)}</ul>}
  </>;
}
