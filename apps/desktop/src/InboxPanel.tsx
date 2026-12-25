import { lazy, Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { activeDecision, attentionDescription, attentionSnoozed, attentionTriage, attentionTriageLabels, attentionTypeLabels, AttentionFiltersSchema, compareAttentionTriage, filterInboxAttention, inboxAttention, nextAttentionWake, parse,
  sentPromptText, snoozedAttention, type Attention, type AttentionFilters, type DraftEditor, type MoguriSdk, type Session, type Snapshot } from "@moguri-dev/sdk";
import { Icon } from "./Icon.tsx";
import { Alert } from "./Alert.tsx";
import { ApprovalCard } from "./ApprovalCard.tsx";
import { QuestionCard } from "./QuestionCard.tsx";
import { ScriptReviewsPanel } from "./ScriptReviewsPanel.tsx";
import { SnoozeMenu } from "./SnoozeMenu.tsx";
import { attentionGroup, attentionRows, nextUnread, triageIcons } from "./inbox.ts";
import { sessionRepository } from "./reference-links.ts";
import { dayTime, upcomingTime } from "./times.tsx";

const RichMessage = lazy(() => import("./RichMessage.tsx"));
const MAX_TIMEOUT = 24 * 3_600_000;
const failure = (error: unknown, fallback: string) => error instanceof Error ? error.message : fallback;

/** Redraws when the next snoozed entry is due. No event marks that moment. */
export function useAttentionWake(entries: readonly Attention[] | undefined): void {
  const [, redraw] = useState(0), wake = entries ? nextAttentionWake(entries) : null;
  useEffect(() => {
    if (wake === null) return;
    let timer: ReturnType<typeof setTimeout>;
    // Browsers cap a timer at 24.8 days, and a sleeping computer delays one, so a long wait goes in steps.
    const wait = () => { const left = wake - Date.now(); if (left <= 0) redraw((count) => count + 1); else timer = setTimeout(wait, Math.min(left + 50, MAX_TIMEOUT)); };
    wait();
    return () => clearTimeout(timer);
  }, [wake]);
}

type Actions = {
  chooseSession: (id: string) => Promise<void>; openPullRequest: (sessionId: string) => void; chooseWork?: (id: string) => void; openTools?: () => void; openAutomations?: () => void;
};
export function AttentionPanel({ sdk, snapshot, editorFor, busy, onDirty, ...actions }: {
  sdk: MoguriSdk; snapshot: Snapshot; editorFor: (session: Session) => DraftEditor; busy: boolean; onDirty: (dirty: boolean) => void;
} & Actions) {
  const [error, setError] = useState(""), [filters, setFilters] = useState<AttentionFilters>({}), [deleting, setDeleting] = useState<string | null>(null);
  // The entry as it was when it was opened: it stays readable after it was settled, until the user moves on.
  const [selected, setSelected] = useState<Attention | null>(null), [snoozing, setSnoozing] = useState<string | null>(null), [done, setDone] = useState(false);
  const container = useRef<HTMLElement>(null), heading = useRef<HTMLHeadingElement>(null), owner = useRef(sdk), questionDirty = useRef(false), replying = useRef(false); owner.current = sdk;
  useAttentionWake(snapshot.attention);
  const compare = compareAttentionTriage(snapshot), active = inboxAttention(snapshot.attention), snoozedCount = snoozedAttention(snapshot.attention).length;
  const matching = filterInboxAttention(snapshot, filters), all = !filters.state || filters.state === "all";
  const unread = matching.filter((entry) => !entry.acknowledged && filters.state !== "snoozed").sort(compare), read = matching.filter((entry) => entry.acknowledged && filters.state !== "snoozed");
  const snoozed = all ? filterInboxAttention(snapshot, { ...filters, state: "snoozed" }) : filters.state === "snoozed" ? matching : [];
  const current = selected ? snapshot.attention.find((entry) => entry.id === selected.id) : undefined;
  const pending = Boolean(current?.active && !current.deleted && !attentionSnoozed(current));
  const shown = current ?? selected;
  useEffect(() => { setError(""); setDeleting(null); setFilters({}); setSelected(null); setSnoozing(null); setDone(false); }, [sdk]);
  const inBatches = async (ids: string[], action: (ids: string[]) => Promise<unknown>, fallback: string): Promise<boolean> => {
    setError("");
    try { for (let offset = 0; offset < ids.length; offset += 100) await action(ids.slice(offset, offset + 100)); return true; }
    catch (error) { if (owner.current === sdk) setError(failure(error, fallback)); return false; }
  };
  const group = (entry: Attention) => attentionGroup(snapshot.attention.filter((other) => other.active && !other.deleted), entry);
  const markRead = (entry: Attention) => inBatches(group(entry).filter((other) => !other.acknowledged).map((other) => other.id), sdk.attention.acknowledge, "Read acknowledgement failed.");
  const markUnread = (entry: Attention) => inBatches(group(entry).map((other) => other.id), sdk.attention.unacknowledge, "It was not marked unread. Refresh Inbox.");
  const select = (entry: Attention | null, focus: "reply" | "detail" | null = "detail") => {
    if (questionDirty.current && entry?.id !== selected?.id) { setError("Send or clear your custom answer first. It has not been sent."); return; }
    replying.current = false; setSelected(entry); setDone(entry === null); setSnoozing(null);
    // Reading is what opening an entry means here; it never answers, approves or resumes anything.
    if (entry && !attentionSnoozed(entry) && group(entry).some((other) => !other.acknowledged)) void markRead(entry);
    if (focus) requestAnimationFrame(() => {
      const root = container.current, target = !entry ? heading.current : focus === "reply" && root?.querySelector<HTMLElement>(".inbox-reply textarea") || root?.querySelector<HTMLElement>(".inbox-detail");
      target?.focus({ preventScroll: true });
      if (entry) root?.querySelector(`[data-attention-id="${CSS.escape(entry.id)}"]`)?.scrollIntoView({ block: "nearest" });
    });
  };
  const upNext = shown ? nextUnread(unread, shown, snapshot) : unread[0] ?? null;
  const advance = () => select(upNext, replying.current ? "reply" : "detail");
  // Answered, approved, snoozed, deleted or replied to: the entry is dealt with, so the next one comes up. Unsent text keeps its place.
  const draftText = shown?.sessionId ? snapshot.sessions.find((session) => session.id === shown.sessionId)?.draft.text : "";
  const settled = selected !== null && !pending && !attentionSnoozed(selected);
  useEffect(() => { if (settled && !draftText?.trim()) { questionDirty.current = false; advance(); } }, [settled, draftText]);
  const snooze = async (entry: Attention, until: string | null) => {
    const ids = group(entry).map((other) => other.id);
    await inBatches(ids, (part) => sdk.attention.snooze(part, until), "It was not snoozed. Refresh Inbox.");
  };
  const remove = async (ids: string[], button: HTMLButtonElement) => {
    const buttons = [...container.current?.querySelectorAll<HTMLButtonElement>("[data-delete-notification]") ?? []];
    const index = buttons.indexOf(button), focused = document.activeElement === button;
    setDeleting(ids[0]!);
    if (await inBatches(ids, sdk.attention.delete, "The notification was not deleted. Refresh Inbox.")) requestAnimationFrame(() => {
      if (!focused || owner.current !== sdk || !container.current?.isConnected || document.activeElement !== document.body) return;
      const remaining = container.current.querySelectorAll<HTMLButtonElement>("[data-delete-notification]");
      (remaining[Math.min(index, remaining.length - 1)] ?? heading.current)?.focus();
    });
    if (owner.current === sdk) setDeleting(null);
  };
  const step = (direction: 1 | -1) => { const entry = shown ? nextUnread(unread, shown, snapshot, direction) : unread.at(direction === 1 ? 0 : -1); if (entry) select(entry); };
  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (event.defaultPrevented || event.isComposing || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || snoozing || !target ||
        !(target === document.body || container.current?.contains(target)) || target.closest("input, textarea, select, [contenteditable='true'], dialog, [popover]")) return;
      const key = event.key.toLowerCase();
      if (key === "j" || key === "k") step(key === "j" ? 1 : -1);
      else if (!shown || !pending) return;
      else if (key === "r") container.current?.querySelector<HTMLElement>(".inbox-reply textarea")?.focus();
      else if (key === "s") setSnoozing("detail");
      else if (key === "u") void (shown.acknowledged ? markUnread(shown) : markRead(shown));
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", press); return () => window.removeEventListener("keydown", press);
  });
  const row = (entry: Attention) => {
    const session = snapshot.sessions.find((session) => session.id === entry.sessionId), entries = group(entry), ids = entries.map((other) => other.id);
    const work = entry.myWork ? snapshot.myWorkRefreshes.find((refresh) => refresh.id === entry.myWork?.refreshId)?.attention.find((value) => value.itemId === entry.messageId) : undefined;
    const triage = attentionTriage(entry, snapshot), isRead = entries.every((other) => other.acknowledged), asleep = attentionSnoozed(entry);
    const title = entry.reason === "tool-suggestion" ? `Suggested tool: ${entry.messageId}` : entry.automation && !session ? `Automation: ${entry.automation.name}` : work ? `${work.repository}#${work.number}` : session?.title ?? "Session removed";
    return <article className={`attention-item ${isRead ? "read" : "unread"}`} data-triage={triage} data-attention-id={entry.id} aria-current={shown?.id === entry.id ? "true" : undefined}
      key={entry.reason === "script-review" ? `scripts:${entry.sessionId}` : entry.id}><Icon name={triageIcons[triage]} />
      <div className="attention-summary">
        <p className="attention-meta"><span className="attention-triage">{attentionTriageLabels[triage]}</span><time dateTime={entry.createdAt}>{dayTime(entry.createdAt)}</time></p>
        <button className="quiet attention-title" onClick={() => select(entry)}>{title}</button>
        {entry.reason === "script-review" && session ? <ScriptReviewsPanel sdk={sdk} session={session} snapshot={snapshot}
          reviewIds={entries.flatMap((other) => other.messageId ? [other.messageId] : [])} onReviewed={() => requestAnimationFrame(() => {
            if (owner.current !== sdk) return;
            (container.current?.querySelector<HTMLButtonElement>(".script-reviews button") ?? heading.current)?.focus();
          })} /> : <p className="attention-text">{attentionDescription(entry, snapshot)}</p>}
        {asleep && <p className="attention-text" role="note">{entry.snooze?.until ? `Returns ${upcomingTime(entry.snooze.until)}` : "Snoozed indefinitely"}</p>}
      </div>
      <div className="attention-actions">
        {asleep ? <button type="button" className="icon-button" aria-label={`Bring back ${title}`} title="Bring back now" onClick={() => void inBatches(ids, sdk.attention.unsnooze, "It was not brought back. Refresh Inbox.")}><Icon name="Undo" /></button> : <>
          <SnoozeMenu label={`Snooze ${title}`} open={snoozing === entry.id} setOpen={(open) => setSnoozing(open ? entry.id : null)} onSnooze={(until) => void snooze(entry, until)} />
          {isRead ? <button type="button" className="icon-button" aria-label={`Mark attention unread ${entry.id}`} title="Mark unread" onClick={() => void markUnread(entry)}><Icon name="Circle" /></button> :
            <button type="button" className="icon-button" aria-label={`Mark attention read ${entry.id}`} title="Mark read, not resolved" onClick={() => void markRead(entry)}><Icon name="Check" /></button>}
        </>}
        <button type="button" className="icon-button" data-delete-notification={entry.id} disabled={deleting !== null} aria-label="Delete notification" title="Delete notification"
          onClick={(event) => void remove(ids, event.currentTarget)}><Icon name="Trash" /></button>
      </div>
    </article>;
  };
  const session = shown ? snapshot.sessions.find((session) => session.id === shown.sessionId) : undefined;
  const unreadRows = attentionRows(unread), readRows = attentionRows(read), snoozedRows = attentionRows(snoozed);
  return <section ref={container} className={`inbox-panel${shown ? " reading" : ""}`} aria-label="Inbox notifications">
    <div className="inbox-list">
      <h2 ref={heading} tabIndex={-1}>Needs your attention</h2>
      <div className="inbox-filter-controls" aria-label="Notification filters">
        <label className="setting-field"><input type="search" aria-label="Search notifications" maxLength={200} value={filters.query ?? ""}
          placeholder="Search notifications" onChange={(event) => setFilters({ ...filters, query: event.target.value })} /></label>
        <label className="setting-field">Type<select aria-label="Notification type" value={filters.type ?? "all"}
          onChange={(event) => setFilters(parse(AttentionFiltersSchema, { ...filters, type: event.target.value }))}>
          <option value="all">All types</option>{Object.entries(attentionTypeLabels).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
        </select></label>
        <label className="setting-field">Read state<select aria-label="Notification read state" value={filters.state ?? "all"}
          onChange={(event) => setFilters(parse(AttentionFiltersSchema, { ...filters, state: event.target.value }))}>
          <option value="all">All notifications</option><option value="unread">Unread</option><option value="read">Read</option><option value="snoozed">Snoozed</option>
        </select></label>
        {(filters.query || filters.type && filters.type !== "all" || !all) && <button type="button" className="quiet" onClick={() => setFilters({})}>Clear filters</button>}
      </div>
      <p className="fine-print" role="status">{matching.length} of {filters.state === "snoozed" ? snoozedCount : active.length} notifications</p>
      {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}
      {!active.length && !snoozedCount ? <p className="fine-print">No notifications. Questions, approvals, failures, pull requests ready to merge and finished work appear here. Reading, snoozing or deleting never answers or approves.</p> :
        !matching.length && !snoozed.length && <p className="fine-print">No matching notifications. Clear the filters to see all pending work.</p>}
      {unreadRows.length > 0 && <section aria-label="Unread"><h3>Unread <span>{unreadRows.length}</span></h3>{unreadRows.map(row)}</section>}
      {readRows.length > 0 && <section aria-label="Read"><h3>Read <span>{readRows.length}</span></h3>{readRows.map(row)}</section>}
      {snoozedRows.length > 0 && <details className="inbox-snoozed" open={filters.state === "snoozed" || undefined}><summary>Snoozed <span>{snoozedRows.length}</span></summary>{snoozedRows.map(row)}</details>}
    </div>
    <div className="inbox-detail" role="group" aria-label="Selected notification" tabIndex={-1}>
      {shown ? <>
        <header>
          <p className="attention-meta" data-triage={attentionTriage(shown, snapshot)}><span className="attention-triage">{attentionTriageLabels[attentionTriage(shown, snapshot)]}</span>
            {session?.projectId && <span>{snapshot.projects.find((project) => project.id === session.projectId)?.name}</span>}<time dateTime={shown.createdAt}>{dayTime(shown.createdAt)}</time></p>
          <h3>{session?.title ?? attentionTypeLabels[shown.reason]}</h3>
          <div className="button-row">
            {session && <button type="button" onClick={() => void actions.chooseSession(session.id)}>Open chat</button>}
            {pending && <><SnoozeMenu label="Snooze" text="Snooze" open={snoozing === "detail"} setOpen={(open) => setSnoozing(open ? "detail" : null)} onSnooze={(until) => void snooze(shown, until)} />
              <button type="button" onClick={() => void (shown.acknowledged ? markUnread(shown) : markRead(shown))}>{shown.acknowledged ? "Mark unread" : "Mark read"}</button></>}
            <button type="button" className="inbox-next" disabled={!upNext} onClick={() => select(upNext)}>Next<Icon name="ChevronRight" /></button>
          </div>
        </header>
        {!pending && <p className="fine-print" role="status">{attentionSnoozed(shown) ? "This is snoozed." : "This was settled. Your unsent reply is kept in the chat."}</p>}
        <InboxDetail key={shown.id} sdk={sdk} snapshot={snapshot} entry={shown} session={session} editor={session && editorFor(session)} busy={busy} setError={setError} actions={actions}
          onDirty={(dirty) => { questionDirty.current = dirty; onDirty(dirty); }} onReplying={(sending) => { replying.current = sending; }} onReplied={advance} />
      </> : <div className="inbox-idle"><Icon name={done && !unread.length ? "CheckPassed" : "Inbox"} />
        <p>{done && !unread.length ? "That was the last one. You're all caught up." : unread.length ? `${unreadRows.length} unread. Open one to read and answer it here.` : "Nothing unread."}</p>
        {unread.length > 0 && <button type="button" className="primary" onClick={() => select(unread[0]!)}>Start with the first</button>}
        <p className="fine-print inbox-keys">{[["J", "next"], ["K", "previous"], ["R", "reply"], ["S", "snooze"], ["U", "read or unread"]].map(([key, action]) => <span key={key}><kbd>{key}</kbd> {action}</span>)}</p></div>}
    </div>
  </section>;
}

function InboxDetail({ sdk, snapshot, entry, session, editor, busy, setError, onDirty, onReplying, onReplied, actions }: {
  sdk: MoguriSdk; snapshot: Snapshot; entry: Attention; session?: Session; editor?: DraftEditor; busy: boolean; setError: (message: string) => void;
  onDirty: (dirty: boolean) => void; onReplying: (sending: boolean) => void; onReplied: () => void; actions: Actions;
}) {
  const question = session ? snapshot.questions.find((question) => question.id === session.pendingQuestionId && question.status === "open") : undefined;
  const reviewing = snapshot.decisions.find((record) => record.sessionId === session?.id && record.turnId === session?.turnId && activeDecision(record))?.source;
  const reply = session?.messages.findLast((message) => message.role === "assistant" && message.text.trim() && (entry.source !== "heuristic" || message.id === entry.messageId)) ??
    session?.messages.findLast((message) => message.role === "assistant" && message.text.trim());
  const prompt = session?.messages.findLast((message) => message.role === "user"), asked = prompt ? sentPromptText(prompt) : "";
  const repository = useMemo(() => session ? sessionRepository(session, snapshot) : null, [session, snapshot]);
  const open = (url: string) => void window.moguri.openExternal(url).catch((error: unknown) => setError(failure(error, "The link could not be opened.")));
  const run = async (action: () => Promise<unknown>) => { setError(""); try { await action(); } catch (error) { setError(failure(error, "The decision was not confirmed. Review the current request.")); } };
  const watch = entry.reason === "ci" ? snapshot.githubOperations.find((operation) => operation.id === entry.messageId)?.ci?.target : undefined;
  // The question card already shows a recorded question and its choices.
  const said = entry.reason === "question" || entry.reason === "completed" || entry.reason === "script-review" ? null : attentionDescription(entry, snapshot);
  return <>
    <div className="inbox-reading">
      {said && <p className="inbox-notice" data-triage={attentionTriage(entry, snapshot)}>{said}</p>}
      {entry.reason === "failed" && session?.lastError && session.lastError !== said && <p className="inbox-notice" data-triage="failure">{session.lastError}</p>}
      <div className="button-row">
        {entry.pullRequest && <><button type="button" className="primary" disabled={!session} onClick={() => session && actions.openPullRequest(session.id)}>Review and merge</button>
          <button type="button" onClick={() => open(entry.pullRequest!.url)}>Open on GitHub</button></>}
        {watch && <button type="button" onClick={() => open(`https://github.com/${watch.repository}/pull/${watch.number}`)}>Open original PR</button>}
        {entry.myWork && <button type="button" disabled={!actions.chooseWork} onClick={() => entry.messageId && actions.chooseWork?.(entry.messageId)}>Open in GitHub work</button>}
        {entry.reason === "tool-suggestion" && <button type="button" disabled={!actions.openTools} onClick={actions.openTools}>Review the tool</button>}
        {entry.automation && !session && <button type="button" disabled={!actions.openAutomations} onClick={actions.openAutomations}>Open Automations</button>}
      </div>
      {asked && <details className="inbox-prompt"><summary>{asked}</summary><p>{asked}</p></details>}
      {reply && <div className="markdown" role="article" aria-label="Latest response"><Suspense fallback={<p>{reply.text}</p>}><RichMessage text={reply.text} repository={repository} openLink={open} /></Suspense></div>}
    </div>
    {session && question && <QuestionCard key={question.batch?.id ?? question.id} sdk={sdk} question={question} questions={snapshot.questions} onDirty={onDirty} decisionPending={reviewing?.kind === "question" && reviewing.questionId === question.id} />}
    {session?.pendingApproval && <ApprovalCard sdk={sdk} session={session} snapshot={snapshot} busy={busy} run={run} reviewing={reviewing?.kind === "tool" && reviewing.approvalId === session.pendingApproval.id} />}
    {session && editor && !question && !session.pendingApproval && session.status !== "archived" && <InboxReply editor={editor} title={session.title} onReplying={onReplying} onReplied={onReplied} setError={setError} />}
  </>;
}

/** A plain reply that shares the chat's own draft, so text typed in either place is never lost. */
function InboxReply({ editor, title, onReplying, onReplied, setError }: { editor: DraftEditor; title: string; onReplying: (sending: boolean) => void; onReplied: () => void; setError: (message: string) => void }) {
  const draft = useSyncExternalStore(editor.subscribe, editor.getState, editor.getState), [sending, setSending] = useState(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const command = /^[/!]/.test(draft.text), ready = Boolean(draft.text.trim()) && !command && !draft.conflict && !sending;
  const send = async () => {
    if (!ready) return;
    setSending(true); setError(""); onReplying(true);
    // The next entry may already be open: sending settles this one, and the user can move on while it is sent.
    try { await editor.send("auto"); if (mounted.current) onReplied(); }
    catch (error) { if (mounted.current) onReplying(false); setError(`${title}: ${failure(error, "the reply was not sent.")}`); }
    finally { setSending(false); }
  };
  return <form className="inbox-reply" onSubmit={(event) => { event.preventDefault(); void send(); }}>
    <textarea rows={2} aria-label={`Reply to ${title}`} placeholder="Reply to the agent..." value={draft.text} readOnly={sending} aria-describedby="inbox-reply-hint"
      onChange={(event) => editor.edit(event.target.value)} onKeyDown={(event) => {
        if (event.key === "Escape") { event.preventDefault(); event.currentTarget.closest<HTMLElement>(".inbox-detail")?.focus(); return; }
        if (event.key !== "Enter" || event.nativeEvent.isComposing || event.keyCode === 229 || event.shiftKey || event.altKey) return;
        event.preventDefault(); void send();
      }} />
    <div className="inbox-reply-actions"><span id="inbox-reply-hint" className="fine-print">{command ? "Open the chat to run commands." : draft.conflict ? "This draft changed elsewhere. Open the chat to choose a version." :
      draft.attachments.length ? `${draft.attachments.length} attached in the chat will be sent too.` : "Enter sends and opens the next one."}</span>
      <button type="submit" className="primary" disabled={!ready} aria-busy={sending || undefined}><Icon name="Send" />Reply and next</button></div>
  </form>;
}
