import { lazy, Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import { autonomyLabel, sentPromptText, singleChatFeed, type DraftEditor, type MoguriSdk, type PullRequestLink, type Session, type SingleChatTask, type Snapshot, type StatusLabel } from "@moguri-dev/sdk";
import mascot from "../../../assets/moguri.svg";
import { Alert } from "./Alert.tsx";
import { ApprovalActions } from "./ApprovalActions.tsx";
import { ApprovalCall, approvalBoundary } from "./ApprovalCall.tsx";
import { GitHubStateIcon } from "./GitHubPickers.tsx";
import { QuestionCard } from "./QuestionCard.tsx";
import { checksLabel, wrongProjectDraft } from "./single-chat-text.ts";
import { sessionRepository } from "./reference-links.ts";
import type { LoadMedia, OpenLink } from "./RichMessage.tsx";
import { useSentInput } from "./sent-input.ts";
import { StatusBadge } from "./StatusBadge.tsx";
import { MessageTime } from "./times.tsx";
import { useFollowScroll } from "./use-follow-scroll.ts";

const RichMessage = lazy(() => import("./RichMessage.tsx"));
type Run = (action: () => Promise<unknown>) => Promise<void>;

const TASK_STATUS: Record<SingleChatTask["state"], StatusLabel> = {
  working: { label: "Working", tone: "running" }, waiting: { label: "Waiting", tone: "running" }, "needs-you": { label: "Needs you", tone: "attention" },
  done: { label: "Done", tone: "completed" }, failed: { label: "Failed", tone: "failed" }, stopped: { label: "Stopped", tone: "stopped" },
};
export function SingleChat({ sdk, snapshot, feedSession, editor, connected, busy, run, modal, focusTaskId, onQuestionDirty, children }: {
  sdk: MoguriSdk; snapshot: Snapshot; feedSession: Session | undefined; editor: DraftEditor | null; connected: boolean; busy: boolean; run: Run;
  modal: (open: boolean) => void; onQuestionDirty: (dirty: boolean) => void;
  /** The task a notification or link asked for: its card is shown. */
  focusTaskId: string | null;
  /** The queue and composer of the feed chat. */
  children: ReactNode;
}) {
  const feed = useMemo(() => singleChatFeed(snapshot), [snapshot]), tasks = new Map(feed?.tasks.map((task) => [task.id, task]) ?? []);
  const [openError, setOpenError] = useState(""), [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (feedSession || !connected) return;
    let current = true;
    setOpenError("");
    sdk.sessions.openSingleChat().catch((error: unknown) => {
      console.error("Opening the single chat failed:", error instanceof Error ? error.message : error);
      if (current) setOpenError(error instanceof Error ? error.message : "The service did not open it.");
    });
    return () => { current = false; };
  }, [sdk, feedSession?.id, connected, attempt]);
  const last = feed?.entries.at(-1), { scroll, content, scrolled, stop } = useFollowScroll(feed?.feedId, `${feed?.entries.length}:${last?.kind === "task" ? last.taskId : ""}`);
  const card = (id: string) => scroll.current?.querySelector<HTMLElement>(`[data-task-id="${CSS.escape(id)}"]`);
  const showCard = (id: string) => { const element = card(id); if (element) { stop(); element.scrollIntoView({ block: "nearest" }); element.focus({ preventScroll: true }); } };
  const marking = useRef("");
  const shownFocus = useRef<string | null>(null);
  useEffect(() => {
    if (!focusTaskId || !tasks.has(focusTaskId) || shownFocus.current === focusTaskId) return;
    shownFocus.current = focusTaskId; showCard(focusTaskId);
  }, [focusTaskId, feed]);
  // A focused window shows these cards, so their notifications are read. Behind another window they stay, or the banner would be lost.
  useEffect(() => {
    if (!feed || !connected) return;
    const shown = new Set([feed.feedId, ...feed.tasks.map((task) => task.id)]);
    const read = () => {
      if (!document.hasFocus()) return;
      const attention = snapshot.attention.filter((entry) => entry.sessionId && shown.has(entry.sessionId) && !entry.deleted && !entry.acknowledged && entry.reason !== "my-work").map((entry) => entry.id);
      const unread = snapshot.sessions.filter((session) => shown.has(session.id) && session.unread);
      const pending = [...attention, ...unread.map((session) => session.id)].join();
      if (!pending || marking.current === pending) return;
      marking.current = pending;
      void Promise.all([...unread.map((session) => sdk.sessions.organize(session.id, { unread: false })), ...(attention.length ? [sdk.attention.acknowledge(attention.slice(-100))] : [])])
        .catch((error: unknown) => { marking.current = ""; console.error("Marking the chat's notifications as read failed; it is retried with the next change:", error instanceof Error ? error.message : error); });
    };
    read(); window.addEventListener("focus", read);
    return () => window.removeEventListener("focus", read);
  }, [sdk, feed, snapshot, connected]);
  const wrongProject = (task: SingleChatTask) => run(async () => {
    if (task.state === "working" || task.state === "needs-you") await sdk.command({ type: "session.stop", sessionId: task.id });
    if (!editor) return;
    editor.edit(wrongProjectDraft(task.title, editor.getState().text));
    document.getElementById(`prompt-${editor.sessionId}`)?.focus();
  });
  if (!feed || !feedSession || !editor) return <div className="loading-state" role={openError ? undefined : "status"}>{openError ?
    <Alert role="alert"><p>The single chat could not be opened. {openError}</p><button type="button" onClick={() => setAttempt((value) => value + 1)}>Try again</button></Alert> : <p>Opening your chat...</p>}</div>;
  return <div className="single-chat">
    <section className="single-chat-conversation" aria-label="Chat">
      <div className="conversation-history"><div ref={scroll} className={`timeline${feed.entries.length ? "" : " timeline-empty"}`} role="log" aria-label="Chat messages" onScroll={scrolled}><div ref={content} className="timeline-content">
        {!feed.entries.length && !feedSession.turnId && <div className="session-empty"><img className="welcome-mascot small" src={mascot} alt="" /><h2>What do you want done?</h2>
          <p>Write it here. Moguri finds the project, starts an agent there and tells you when it is finished.</p>
          {!snapshot.projects.length && <p>No project is imported yet. Add one in Settings / Repositories first.</p>}</div>}
        {feed.entries.map((entry, index) => {
          if (entry.kind === "task") {
            const task = tasks.get(entry.taskId), session = snapshot.sessions.find((value) => value.id === entry.taskId);
            return task && session && <TaskCard key={`task:${task.id}`} sdk={sdk} snapshot={snapshot} task={task} session={session} busy={busy} run={run} modal={modal} onQuestionDirty={onQuestionDirty} wrongProject={() => void wrongProject(task)} />;
          }
          if (entry.kind === "overlap") return <p key={`overlap:${index}`} className="single-chat-note" role="note">
            {entry.taskIds.map((id) => `"${tasks.get(id)?.title}"`).join(" and ")} change the same {entry.files.length === 1 ? "file" : "files"}: {entry.files.slice(0, 3).join(", ")}{entry.files.length > 3 ? ` and ${entry.files.length - 3} more` : ""}. The agents were told and are coordinating.</p>;
          const message = feedSession.messages.find((value) => value.id === entry.id);
          return <article key={`message:${entry.id}`} className={`message ${entry.role}`} aria-label={entry.role === "user" ? "Your message" : entry.role === "notice" ? "Notice" : "Moguri"}>
            <header><strong>{entry.role === "user" ? "You" : "Moguri"}</strong><MessageTime at={entry.at} /></header>
            <Rich text={entry.role === "user" && message ? sentPromptText(message) : entry.text} modal={modal} run={run} />
            {Boolean(message?.attachments?.length) && <div className="attachment-list">{message!.attachments!.map((attachment) => <span key={attachment.id}>{attachment.path}</span>)}</div>}
          </article>;
        })}
        <SentMessage session={feedSession} editor={editor} />
        {feedSession.turnId && !feedSession.pendingApproval && <p className="single-chat-note" role="status">Finding the right project...</p>}
        <SessionDecision sdk={sdk} snapshot={snapshot} session={feedSession} busy={busy} run={run} onQuestionDirty={onQuestionDirty} />
      </div></div></div>
      {children}
      <p className="fine-print single-chat-hint">The model here only finds the project. Agents use the model and autonomy of your startup defaults.</p>
    </section>
    <PullRequestPane feed={feed.pullRequests} tasks={tasks} run={run} showCard={showCard} />
  </div>;
}

/** The message the user just sent, until the chat's own turn shows it. */
function SentMessage({ session, editor }: { session: Session; editor: DraftEditor }) {
  const pending = useSyncExternalStore(editor.subscribe, () => editor.getState().pendingInput, () => editor.getState().pendingInput), sent = useSentInput(pending, session);
  if (!sent || session.turnId && session.messages.findLast((message) => message.role === "user")?.text === sent.text) return null;
  return <article className="message user" aria-label="Your message" aria-busy="true"><header><strong>You</strong><MessageTime at={sent.at} /></header>
    {sent.text && <div className="markdown"><p>{sent.text}</p></div>}<span className="sr-only" role="status">{sent.status}</span></article>;
}

function Rich({ text, modal, run, repository = null, loadMedia = null }: { text: string; modal: (open: boolean) => void; run: Run; repository?: string | null; loadMedia?: LoadMedia | null }) {
  const openLink: OpenLink = (href) => void run(() => window.moguri.openExternal(href));
  return <div className="markdown"><Suspense fallback={<p>{text}</p>}><RichMessage text={text} repository={repository} openLink={openLink} loadMedia={loadMedia} modal={modal} /></Suspense></div>;
}

/** An approval or question a session waits on. Null when it waits on nothing. */
function SessionDecision({ sdk, snapshot, session, busy, run, onQuestionDirty }: { sdk: MoguriSdk; snapshot: Snapshot; session: Session; busy: boolean; run: Run; onQuestionDirty: (dirty: boolean) => void }) {
  const approval = session.pendingApproval, question = snapshot.questions.find((value) => value.id === session.pendingQuestionId && value.status === "open");
  return <>
    {question && <QuestionCard key={question.batch?.id ?? question.id} sdk={sdk} question={question} questions={snapshot.questions} onDirty={onQuestionDirty} />}
    {approval && <section className="approval" aria-label="Tool approval"><div className="approval-body">
      <div className="approval-heading"><span className="attention-dot" /><strong>Your approval is required</strong><span>{autonomyLabel(session.controls.autonomy)}</span></div>
      <ApprovalCall call={approval.call} snapshot={snapshot} boundary={approvalBoundary(approval.call, session.controls.env)} />
    </div><ApprovalActions key={approval.id} sdk={sdk} session={session} busy={busy} run={run} /></section>}
  </>;
}

function TaskCard({ sdk, snapshot, task, session, busy, run, modal, onQuestionDirty, wrongProject }: {
  sdk: MoguriSdk; snapshot: Snapshot; task: SingleChatTask; session: Session; busy: boolean; run: Run; modal: (open: boolean) => void; onQuestionDirty: (dirty: boolean) => void; wrongProject: () => void;
}) {
  const loadMedia = useMemo<LoadMedia>(() => (path) => sdk.workspaces.media(task.id, path), [sdk, task.id]);
  const running = task.state === "working" || task.state === "needs-you", archived = session.status === "archived";
  return <article className="single-chat-task" data-task-id={task.id} data-task-state={task.state} aria-label={`Task: ${task.title}`} tabIndex={-1}>
    <header><div><strong>{task.title}</strong>{task.project && <span>{task.project}</span>}</div><StatusBadge status={TASK_STATUS[task.state]} /></header>
    {task.error && <Alert as="p" className="inline-error">{task.error}</Alert>}
    {/* An earlier reply does not answer the request the agent is working on now. */}
    {task.reply && !running && <Rich text={task.reply.text} modal={modal} run={run} repository={sessionRepository(session, snapshot)} loadMedia={loadMedia} />}
    <SessionDecision sdk={sdk} snapshot={snapshot} session={session} busy={busy} run={run} onQuestionDirty={onQuestionDirty} />
    {task.pullRequests.length > 0 && <ul className="single-chat-links" aria-label={`Pull requests of ${task.title}`}>{task.pullRequests.map((link) => <li key={link.url}><PullRequestLinks link={link} run={run} /></li>)}</ul>}
    <footer>
      {!archived && <TaskReply sdk={sdk} task={task} />}
      {running && <button type="button" disabled={busy} aria-label={`Stop ${task.title}`} onClick={() => void run(() => sdk.command({ type: "session.stop", sessionId: task.id }))}>Stop</button>}
      {!archived && <button type="button" disabled={busy} aria-label={`Wrong project: ${task.title}`} title="Stops this task and lets you say where it belongs" onClick={wrongProject}>Wrong project</button>}
    </footer>
  </article>;
}

/** A reply that goes straight to this task's agent. */
function TaskReply({ sdk, task }: { sdk: MoguriSdk; task: SingleChatTask }) {
  const [open, setOpen] = useState(false), [text, setText] = useState(""), [sending, setSending] = useState(false), [error, setError] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  const close = () => { setOpen(false); setError(""); requestAnimationFrame(() => trigger.current?.focus()); };
  const send = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!text.trim() || sending) return;
    setSending(true); setError("");
    try { await sdk.sessions.replyToTask(task.id, text.trim()); setText(""); close(); }
    catch (failure) { setError(`Your reply was not sent. ${failure instanceof Error ? failure.message : "Try again."}`); }
    finally { setSending(false); }
  };
  if (!open) return <button ref={trigger} type="button" aria-label={`Reply to ${task.title}`} onClick={() => setOpen(true)}>Reply</button>;
  return <form className="single-chat-reply" onSubmit={(event) => void send(event)} onKeyDown={(event) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape") { event.stopPropagation(); close(); }
    else if (event.key === "Enter" && !event.shiftKey && event.target instanceof HTMLTextAreaElement) { event.preventDefault(); void send(); }
  }}>
    <textarea autoFocus rows={2} aria-label={`Your reply to ${task.title}`} placeholder="Reply to this agent" value={text} onChange={(event) => setText(event.target.value)} />
    <div className="button-row"><button type="submit" className="primary" disabled={!text.trim() || sending}>Send reply</button><button type="button" onClick={close}>Cancel</button></div>
    {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}
  </form>;
}

function PullRequestLinks({ link, run }: { link: PullRequestLink; run: Run }) {
  const open = (url: string) => void run(() => window.moguri.openExternal(url)), name = `${link.repo}#${link.number}`;
  return <>
    {link.state === "unknown" ? <span className="github-state" data-github-state="unknown" role="img" aria-label="State not read yet">?</span> : <GitHubStateIcon kind="pull" item={{ state: link.state, draft: link.draft ?? false }} />}
    <button type="button" className="link-button" title={link.url} onClick={() => open(link.url)}>{name}</button>
    <button type="button" className="link-button" data-ci={link.checks?.failed ? "failed" : undefined} aria-label={`${checksLabel(link)}, open the checks of ${name}`} onClick={() => open(`${link.url}/checks`)}>{checksLabel(link)}</button>
  </>;
}

function PullRequestPane({ feed, tasks, run, showCard }: { feed: { pullRequest: PullRequestLink; taskIds: string[] }[]; tasks: ReadonlyMap<string, SingleChatTask>; run: Run; showCard: (id: string) => void }) {
  return <aside className="single-chat-pulls" aria-label="Open pull requests">
    <h2>Open pull requests{feed.length > 0 && ` (${feed.length})`}</h2>
    {feed.length ? <ul>{feed.map(({ pullRequest, taskIds }) => <li key={pullRequest.url}>
      <div className="single-chat-links"><PullRequestLinks link={pullRequest} run={run} /></div>
      {taskIds.map((id) => <button type="button" key={id} className="single-chat-pull-task" title="Show in the chat" onClick={() => showCard(id)}>{tasks.get(id)?.title}</button>)}
    </li>)}</ul> : <p className="fine-print">Pull requests your agents open appear here.</p>}
  </aside>;
}
