import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { arrangeGithubFeed, oneChatSuggestions, oneChatView, type GithubFeedGroup, type GithubFeedItem, type GithubFeedProblem, type MoguriSdk, type OneChatCard, type OneChatCardState, type Snapshot } from "@moguri-dev/sdk";
import { Alert } from "./Alert.tsx";
import { ApprovalCard } from "./ApprovalCard.tsx";
import { Icon } from "./Icon.tsx";
import { QuestionCard } from "./QuestionCard.tsx";
import { dayTime, MessageTime } from "./times.tsx";

const RichMessage = lazy(() => import("./RichMessage.tsx"));
const STATES: Record<OneChatCardState, string> = { working: "Working", waiting: "Waiting", needs_you: "Needs you", done: "Done", failed: "Failed", stopped: "Stopped" };
const DOTS: Record<OneChatCardState, string> = { working: "running", waiting: "queued", needs_you: "approval", done: "completed", failed: "failed", stopped: "stopped" };
const KINDS: Record<GithubFeedItem["kind"], string> = { pull: "Pull requests", dependency: "Dependency updates", vulnerability: "Vulnerabilities" };
type View = { kind: "chat" } | { kind: "projects" } | { kind: "project"; id: string } | { kind: "inbox" };
type Run = (action: () => Promise<unknown>) => Promise<void>;
const openLink = async (href: string) => { await window.moguri.openExternal(href); };
const Words = ({ text }: { text: string }) => <div className="markdown"><Suspense fallback={<p>{text}</p>}><RichMessage text={text} openLink={openLink} /></Suspense></div>;

/** One task: what its agent said last, what it waits for, and the user's two ways to correct it. */
function TaskCard({ sdk, snapshot, card, busy, run, wrongProject, showProject }: { sdk: MoguriSdk; snapshot: Snapshot; card: OneChatCard; busy: boolean; run: Run; wrongProject: (card: OneChatCard) => void; showProject: boolean }) {
  const [reply, setReply] = useState<string | null>(null);
  const session = snapshot.sessions.find((value) => value.id === card.sessionId), question = session && snapshot.questions.find((entry) => entry.id === session.pendingQuestionId && entry.status === "open");
  if (!session) return null;
  const project = snapshot.projects.find((value) => value.id === card.projectId)?.name ?? "Removed project", running = Boolean(session.turnId || session.queue.some((item) => !item.held));
  const send = () => { const text = reply?.trim(); if (text) void run(async () => { await sdk.oneChat.reply(card.sessionId, text); setReply(null); }); };
  return <article className="one-chat-card" aria-label={`Task ${card.title}`} data-state={card.state}>
    <header><span className="status-dot session-status-dot" data-session-state={DOTS[card.state]} aria-hidden="true" /><strong>{card.title}</strong><span className="one-chat-state">{STATES[card.state]}</span></header>
    <p className="fine-print">{showProject ? `${project}, ` : ""}{dayTime(card.updatedAt)}{card.reason ? `. ${card.reason}` : ""}</p>
    {card.reply && <Words text={card.reply} />}
    {card.pullRequests.length > 0 && <ul className="one-chat-links">{card.pullRequests.map((link) => <li key={link.url}><button type="button" className="quiet" onClick={() => void run(() => openLink(link.url))}>{link.repo}#{link.number}</button>
      <small>{link.state === "unknown" ? "Not read yet" : link.state}{link.checks?.failed ? `, ${link.checks.failed} failed checks` : link.checks?.running ? ", checks running" : link.checks?.total ? ", checks passed" : ""}</small></li>)}</ul>}
    {question && <QuestionCard key={question.batch?.id ?? question.id} sdk={sdk} question={question} questions={snapshot.questions} />}
    <ApprovalCard sdk={sdk} session={session} snapshot={snapshot} busy={busy} run={run} reviewing={false} />
    {reply === null ? <div className="button-row"><button type="button" onClick={() => setReply("")}>Reply</button><button type="button" disabled={busy} onClick={() => void run(async () => { if (running) await sdk.command({ type: "session.stop", sessionId: card.sessionId }); wrongProject(card); })}>Wrong project</button>
      {session.turnId && <button type="button" disabled={busy || session.status === "stopping"} onClick={() => void run(() => sdk.command({ type: "session.stop", sessionId: card.sessionId }))}>Stop</button>}</div> :
      <form className="one-chat-reply" onSubmit={(event) => { event.preventDefault(); send(); }}><textarea aria-label={`Reply to ${card.title}`} autoFocus rows={2} value={reply} onChange={(event) => setReply(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); send(); } }} />
        <div className="button-row"><button type="submit" className="primary" disabled={busy || !reply.trim()}>Send reply</button><button type="button" onClick={() => setReply(null)}>Cancel</button></div></form>}
  </article>;
}

function Feed({ sdk, snapshot, run, work }: { sdk: MoguriSdk; snapshot: Snapshot; run: Run; work: (item: GithubFeedItem) => void }) {
  const [items, setItems] = useState<GithubFeedItem[]>([]), [problems, setProblems] = useState<GithubFeedProblem[]>([]), [readAt, setReadAt] = useState(""), [error, setError] = useState(""), [loading, setLoading] = useState(false), [attempt, setAttempt] = useState(0);
  const [group, setGroup] = useState<GithubFeedGroup>("project"), [sort, setSort] = useState<"newest" | "oldest" | "severity">("newest"), [kind, setKind] = useState<GithubFeedItem["kind"] | "all">("all"), [text, setText] = useState("");
  const projects = snapshot.projects.map((project) => project.id).join(" ");
  useEffect(() => {
    let live = true; setLoading(true);
    sdk.oneChat.inbox().then((found) => { if (live) { setItems(found.items); setProblems(found.problems); setReadAt(new Date().toISOString()); setError(""); } }, (problem: unknown) => {
      const message = problem instanceof Error ? problem.message : "GitHub could not be read."; console.error("One chat inbox:", message); if (live) setError(message);
    }).finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [sdk, projects, attempt]);
  const name = (id: string) => snapshot.projects.find((project) => project.id === id)?.name ?? "Removed project", groups = arrangeGithubFeed(items, { group, sort, text, ...(kind === "all" ? {} : { kinds: [kind] }) });
  return <section className="one-chat-feed" aria-label="GitHub inbox">
    <div className="one-chat-filters"><input type="search" aria-label="Search the inbox" placeholder="Search" value={text} onChange={(event) => setText(event.target.value)} />
      <select aria-label="Show" value={kind} onChange={(event) => setKind(event.target.value as typeof kind)}><option value="all">Everything</option>{Object.entries(KINDS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
      <select aria-label="Group by" value={group} onChange={(event) => setGroup(event.target.value as GithubFeedGroup)}><option value="project">By project</option><option value="kind">By kind</option><option value="none">No groups</option></select>
      <select aria-label="Sort by" value={sort} onChange={(event) => setSort(event.target.value as typeof sort)}><option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="severity">Most severe first</option></select>
      <button type="button" className="icon-button" aria-label="Read GitHub again" title="Read GitHub again" disabled={loading} onClick={() => setAttempt((value) => value + 1)}><Icon name="Refresh" /></button></div>
    {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}
    {problems.length > 0 && <details><summary>{problems.length} lists could not be read</summary><ul>{problems.map((problem) => <li key={`${problem.projectId}:${problem.list}`}>{name(problem.projectId)}, {problem.list === "pulls" ? "pull requests" : "vulnerabilities"}: {problem.message}</li>)}</ul></details>}
    <p className="fine-print" role="status">{loading ? "Reading GitHub..." : readAt ? `Read ${dayTime(readAt)}.` : ""}</p>
    {!loading && !error && !groups.length && <p>{items.length ? "Nothing matches." : problems.length ? "Nothing else is open." : "Nothing is open."}</p>}
    {groups.map(({ key, items: found }) => <section key={key}>{key && <h2>{group === "kind" ? KINDS[key as GithubFeedItem["kind"]] : name(key)}</h2>}<ul className="one-chat-items">{found.map((item) => <li key={item.url}>
      <button type="button" className="one-chat-item" onClick={() => void run(() => openLink(item.url))}><span>{item.title}</span><small>{item.repository}#{item.number}{item.severity ? `, ${item.severity}` : ""}{item.draft ? ", draft" : ""}{item.author ? `, ${item.author}` : ""}, {dayTime(item.updatedAt)}</small></button>
      <button type="button" onClick={() => work(item)}>Work on it</button></li>)}</ul></section>)}
  </section>;
}

/** One chat mode (experimental): one place to type, one chat per project and an inbox. The tasks are ordinary chats, so turning it off loses nothing. */
export function OneChat({ sdk, snapshot, focusSessionId, busy, run, openSettings }: { sdk: MoguriSdk; snapshot: Snapshot; focusSessionId: string | null; busy: boolean; run: Run; openSettings: () => void }) {
  const [view, setView] = useState<View>({ kind: "chat" }), [search, setSearch] = useState(""), [order, setOrder] = useState<"recent" | "name">("recent"), [state, setState] = useState<OneChatCardState | "all">("all");
  const draftKey = `moguri.one-chat-draft.${sdk.profileId}`, [text, setText] = useState(() => localStorage.getItem(draftKey) ?? ""), [sending, setSending] = useState(false), box = useRef<HTMLTextAreaElement>(null), end = useRef<HTMLDivElement>(null);
  const all = useMemo(() => oneChatView(snapshot), [snapshot]), feed = snapshot.sessions.find((session) => session.id === snapshot.oneChat.sessionId);
  useEffect(() => { try { if (text) localStorage.setItem(draftKey, text); else localStorage.removeItem(draftKey); } catch (error) { console.warn("The one chat draft was not saved:", error instanceof Error ? error.message : error); } }, [text, draftKey]);
  // A notification or link names a task; its project's chat is where that task is shown here.
  const firstFocus = useRef(focusSessionId);
  useEffect(() => {
    if (focusSessionId === firstFocus.current) return;
    firstFocus.current = null;
    const task = snapshot.oneChat.tasks.find((value) => value.sessionId === focusSessionId); setView(task ? { kind: "project", id: task.projectId } : { kind: "chat" });
  }, [focusSessionId]);
  const fill = (value: string) => { setText(value); setView({ kind: "chat" }); requestAnimationFrame(() => box.current?.focus()); };
  const wrongProject = (card: OneChatCard) => fill(`"${card.title}" was the wrong project. The right one is `);
  const send = async () => {
    const value = text.trim(); if (!value || sending) return;
    setSending(true);
    try { await run(async () => { await sdk.oneChat.send(value); setText((current) => current.trim() === value ? "" : current); }); } finally { setSending(false); }
  };
  const project = view.kind === "project" ? all.projects.find((value) => value.projectId === view.id) : undefined;
  const cards = (ids: readonly string[]) => ids.flatMap((id) => all.cards.filter((card) => card.sessionId === id)).map((card) => <TaskCard key={card.sessionId} sdk={sdk} snapshot={snapshot} card={card} busy={busy} run={run} wrongProject={wrongProject} showProject={!project} />);
  const waiting = feed?.queue.filter((item) => !item.held) ?? [], entries = all.entries.length + waiting.length;
  useEffect(() => { if (view.kind === "chat") end.current?.scrollIntoView({ block: "end" }); }, [view.kind, entries]);
  const title = (id: string) => snapshot.sessions.find((session) => session.id === id)?.title ?? "a deleted chat", suggestions = oneChatSuggestions(snapshot);
  const projects = all.projects.filter((value) => (state === "all" || value.cards.some((card) => card.state === state)) && value.name.toLowerCase().includes(search.trim().toLowerCase())).sort((a, b) => order === "name" ? a.name.localeCompare(b.name) : 0);
  const needsYou = all.cards.filter((card) => card.state === "needs_you").length;
  return <section className="one-chat" aria-label="One chat">
    <header className="one-chat-header"><nav aria-label="One chat views"><button type="button" aria-pressed={view.kind === "chat"} onClick={() => setView({ kind: "chat" })}>Chat</button>
      <button type="button" aria-pressed={view.kind === "projects" || view.kind === "project"} onClick={() => setView({ kind: "projects" })}>Projects{needsYou > 0 && <span className="one-chat-count" aria-label={`${needsYou} need you`}>{needsYou}</span>}</button>
      <button type="button" aria-pressed={view.kind === "inbox"} onClick={() => setView({ kind: "inbox" })}>Inbox</button></nav>
      <span className="button-row"><button type="button" title="Every task becomes an ordinary chat. Running work continues." onClick={() => void run(() => sdk.oneChat.setEnabled(false))}>Standard view</button>
        <button type="button" className="icon-button" aria-label="Settings" title="Settings" onClick={openSettings}><Icon name="Settings" /></button></span></header>
    <div className="one-chat-body">
      {view.kind === "inbox" ? <Feed sdk={sdk} snapshot={snapshot} run={run} work={(item) => fill(`Work on ${item.title} (${item.url})`)} /> :
      view.kind === "projects" ? <section aria-label="Project chats"><div className="one-chat-filters"><input type="search" aria-label="Search projects" placeholder="Search" value={search} onChange={(event) => setSearch(event.target.value)} />
        <select aria-label="State" value={state} onChange={(event) => setState(event.target.value as typeof state)}><option value="all">Any state</option>{Object.entries(STATES).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
        <select aria-label="Order" value={order} onChange={(event) => setOrder(event.target.value as typeof order)}><option value="recent">Most recent first</option><option value="name">By name</option></select></div>
        <ul className="one-chat-items">{projects.map((value) => <li key={value.projectId}><button type="button" className="one-chat-item" onClick={() => setView({ kind: "project", id: value.projectId })}><span><span className="status-dot session-status-dot" data-session-state={DOTS[value.state]} aria-hidden="true" /> {value.name}</span>
          <small>{STATES[value.state]}, {value.cards.length} {value.cards.length === 1 ? "task" : "tasks"}, {dayTime(value.updatedAt)}</small></button></li>)}</ul>
        {!projects.length && <p>{all.projects.length ? "Nothing matches." : "A project appears here once you ask for something in it."}</p>}</section> :
      view.kind === "project" ? <section aria-label={`${project?.name ?? "Project"} chat`}><h1>{project?.name ?? "Removed project"}</h1>{project && cards(project.cards.map((card) => card.sessionId).reverse())}</section> :
      <section aria-label="Messages" className="one-chat-messages">
        {!entries && <div className="one-chat-empty"><h1>What should get done?</h1><p>Say it in your own words. Moguri finds the right project and starts there without asking.</p></div>}
        {all.entries.map((entry) => entry.kind === "user" ? <article key={entry.id} className="one-chat-user"><p>{entry.text}</p><MessageTime at={entry.at} /></article> : entry.kind === "moguri" ? <article key={entry.id} className="one-chat-moguri"><Words text={entry.text} /></article> :
          entry.kind === "tasks" ? <div key={entry.id} className="one-chat-tasks">{cards(entry.sessionIds)}</div> :
          <p key={entry.id} className="fine-print" role="note">"{title(entry.overlap.earlierSessionId)}" and "{title(entry.overlap.laterSessionId)}" change the same files. The later one was told to adapt.</p>)}
        {waiting.map((item) => <article key={item.id} className="one-chat-user"><p>{item.text}</p><small>Waiting</small></article>)}
        {all.busy ? <p className="fine-print" role="status"><Icon name="Progress" /> Finding the right project...</p> : feed && ["failed", "partial"].includes(feed.status) && <Alert as="p" className="inline-error" role="alert">{feed.lastError ?? "The last message was not handed over."}</Alert>}
        <div ref={end} /></section>}
    </div>
    {view.kind === "chat" && <footer className="one-chat-footer">{!text && suggestions.length > 0 && <div className="one-chat-suggestions" aria-label="Suggestions" role="group">{suggestions.map((entry) => <button type="button" key={entry.id} onClick={() => fill(entry.text)}>{entry.text}</button>)}</div>}
      <form onSubmit={(event) => { event.preventDefault(); void send(); }}><textarea ref={box} aria-label="Message" rows={3} placeholder="Ask for anything, in any project" value={text} onChange={(event) => setText(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send(); } }} />
        <button type="submit" className="primary icon-button" aria-label="Send" disabled={sending || !text.trim()}><Icon name="Send" /></button></form></footer>}
  </section>;
}
