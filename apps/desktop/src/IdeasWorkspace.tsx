import { flushSync } from "react-dom";
import { useEffect, useRef, useState } from "react";
import { sessionTitle, type Idea, type MoguriSdk, type Snapshot } from "@moguri-dev/sdk";
import { Alert } from "./Alert.tsx";
import { chatSubmission } from "./ChatComposer.tsx";
import { Icon } from "./Icon.tsx";
import { mentionedProjects, projectMention, shownIdeas, type IdeasFilter } from "./ideas.ts";
import { dayTime } from "./times.tsx";

const failure = (error: unknown) => error instanceof Error ? error.message : "Nothing was changed.";
let unsent = "";
/** Notes for later, written like messages. No model reads one until the user starts work on it (D146). */
export function IdeasWorkspace({ sdk, snapshot, openSession, keepAsDraft }: {
  sdk: MoguriSdk; snapshot: Snapshot; openSession: (id: string) => Promise<void>;
  /** Puts the text in the chat's message box when it could not be sent, for example because no model is chosen yet. */
  keepAsDraft: (sessionId: string, text: string) => void;
}) {
  const [text, setTextState] = useState(unsent), [caret, setCaret] = useState(0), [picked, setPicked] = useState<string | null>(null);
  const [filter, setFilter] = useState<IdeasFilter>("open"), [query, setQuery] = useState(""), [error, setError] = useState(""), [notice, setNotice] = useState(""), [busy, setBusy] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null), end = useRef<HTMLDivElement>(null);
  const setText = (value: string) => { unsent = value; setTextState(value); };
  const projectName = (id: string | null) => id === null ? "" : snapshot.projects.find((project) => project.id === id)?.name ?? "Removed project";
  const ideas = snapshot.ideas ?? [], shown = shownIdeas(ideas, filter, query, projectName), count = (status: IdeasFilter) => ideas.filter((idea) => idea.status === status).length;
  const suggested = mentionedProjects(text, caret, snapshot.projects);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [filter, count("open")]);
  const act = async (operation: () => Promise<unknown>): Promise<boolean> => {
    setBusy(true); setError(""); setNotice("");
    try { await operation(); return true; } catch (problem) { console.error("Idea:", failure(problem)); setError(failure(problem)); return false; } finally { setBusy(false); }
  };
  const save = async () => {
    const value = text.trim();
    if (!value || busy) return;
    if (await act(() => sdk.ideas.create(value, picked ?? undefined))) { setText(""); setPicked(null); setFilter("open"); }
    input.current?.focus();
  };
  const start = (idea: Idea) => act(async () => {
    const oneChat = sdk.oneChat.enabled(), sessionId = oneChat ? await sdk.oneChat.open() : (await sdk.sessions.create(idea.projectId)).id;
    if (!sessionId) throw new Error("The new chat was not created. The idea is unchanged.");
    await sdk.refresh();
    try { await sdk.ideas.start(idea.id, { sessionId }); setNotice(oneChat ? "Sent to your one chat." : "Work started. The chat is under Started."); }
    catch (problem) {
      // The idea is linked before its text is sent, so what is missing is only the message.
      if (sdk.ideas.get(idea.id).sessionId !== sessionId) throw problem;
      keepAsDraft(sessionId, idea.text); await openSession(sessionId); throw problem;
    }
  });
  const mention = (project: Snapshot["projects"][number]) => {
    const name = projectMention(project), from = suggested!.from;
    if (!name) { setPicked(project.id); setText(text.slice(0, from) + text.slice(caret)); }
    else {
      // Committed first, so the caret is in place before the next key is typed.
      const at = from + name.length; flushSync(() => { setText(text.slice(0, from) + name + text.slice(caret)); setCaret(at); });
      input.current?.focus(); input.current?.setSelectionRange(at, at);
    }
  };
  return <section className="ideas-workspace" aria-label="Ideas">
    <header className="ideas-toolbar">
      <div className="pr-segmented" role="group" aria-label="Show ideas">{(["open", "started"] as const).map((value) =>
        <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)}>{value === "open" ? "Open" : "Started"} ({count(value)})</button>)}</div>
      <input type="search" aria-label="Search ideas" placeholder="Search ideas" value={query} maxLength={200} onChange={(event) => setQuery(event.target.value)} />
    </header>
    <div className="ideas-list-scroll">
      {shown.length ? <ul className="ideas-list" aria-label={filter === "open" ? "Open ideas" : "Started ideas"}>{shown.map((idea) =>
        <IdeaRow key={idea.id} idea={idea} snapshot={snapshot} busy={busy} start={() => void start(idea)} openSession={openSession} act={act} sdk={sdk} />)}</ul> :
        <p className="ideas-empty">{query.trim() ? "No idea matches." : filter === "started" ? "Ideas you start work on move here." : "Write down what you want to do later. No model reads it until you start work on it."}</p>}
      <div ref={end} />
    </div>
    {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}
    {notice && <p className="fine-print" role="status">{notice}</p>}
    <form className="composer ideas-composer" aria-label="New idea" onSubmit={(event) => { event.preventDefault(); void save(); }}>
      {suggested && <div className="ideas-mentions" role="group" aria-label="Projects to mention">{suggested.projects.map((project) =>
        <button key={project.id} type="button" className="quiet" onClick={() => mention(project)}><Icon name="Files" />{project.name}</button>)}</div>}
      <div className="composer-input"><textarea ref={input} aria-label="Idea" autoFocus value={text} maxLength={16_000} placeholder="An idea for later. Mention a project with @ to assign it."
        onChange={(event) => { setText(event.target.value); setCaret(event.target.selectionStart); }} onSelect={(event) => setCaret(event.currentTarget.selectionStart)}
        onKeyDown={(event) => { if (chatSubmission(event)) void save(); }} /></div>
      <div className="composer-toolbar">
        <div className="composer-leading"><label className="ideas-project"><span className="sr-only">Project for this idea</span><select aria-label="Project for this idea" value={picked ?? ""} onChange={(event) => setPicked(event.target.value || null)}>
          <option value="">Project from the text</option>{snapshot.projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}</select></label></div>
        <div className="composer-trailing"><button type="submit" className="primary icon-button composer-send" aria-label="Save idea" title="Save idea" disabled={busy || !text.trim()}><Icon name="Send" /></button></div>
      </div>
    </form>
  </section>;
}

function IdeaRow({ sdk, idea, snapshot, busy, start, openSession, act }: {
  sdk: MoguriSdk; idea: Idea; snapshot: Snapshot; busy: boolean; start: () => void; openSession: (id: string) => Promise<void>; act: (operation: () => Promise<unknown>) => Promise<boolean>;
}) {
  const [editing, setEditing] = useState<string | null>(null), [deleting, setDeleting] = useState(false);
  const session = idea.sessionId ? snapshot.sessions.find((value) => value.id === idea.sessionId) : undefined;
  if (editing !== null) return <li className="idea editing"><form aria-label="Edit idea" onSubmit={(event) => {
    event.preventDefault(); void act(() => sdk.ideas.update(idea.id, { text: editing.trim() })).then((saved) => { if (saved) setEditing(null); });
  }}><textarea aria-label="Idea text" autoFocus value={editing} maxLength={16_000} onChange={(event) => setEditing(event.target.value)} />
    <div className="button-row"><button type="submit" className="primary" disabled={busy || !editing.trim()}>Save</button><button type="button" onClick={() => setEditing(null)}>Cancel</button></div></form></li>;
  return <li className="idea" data-idea-status={idea.status}>
    <p className="idea-text">{idea.text}</p>
    <div className="idea-meta"><time dateTime={idea.createdAt}>{dayTime(idea.createdAt)}</time>
      {idea.status === "open" ? <select aria-label="Project" value={idea.projectId ?? ""} disabled={busy} onChange={(event) => { const projectId = event.target.value || null; void act(() => sdk.ideas.update(idea.id, { projectId })); }}>
        <option value="">No project</option>{snapshot.projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}</select> :
        session ? <button type="button" className="quiet" onClick={() => void openSession(session.id)}>{sessionTitle(session, 80, "New chat")}</button> : <span>Its chat was deleted</span>}
      <span className="idea-actions">
        {idea.status === "open" ? <button type="button" className="primary" disabled={busy} onClick={start}><Icon name="Play" />Start work</button> :
          <button type="button" disabled={busy} onClick={() => void act(() => sdk.ideas.reopen(idea.id))}>Move back to open</button>}
        {idea.status === "open" && <button type="button" className="icon-button" aria-label="Edit idea" title="Edit" disabled={busy} onClick={() => setEditing(idea.text)}><Icon name="Edit" /></button>}
        {deleting ? <><button type="button" className="danger" disabled={busy} onClick={() => void act(() => sdk.ideas.delete(idea.id))}>Delete idea</button><button type="button" onClick={() => setDeleting(false)}>Keep</button></> :
          <button type="button" className="icon-button" aria-label="Delete idea" title="Delete" disabled={busy} onClick={() => setDeleting(true)}><Icon name="Trash" /></button>}
      </span></div>
  </li>;
}
