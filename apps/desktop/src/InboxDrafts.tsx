import { useRef, useState, type ReactNode } from "react";
import { sessionTitle, type Attachment, type DraftEditor, type MoguriSdk, type ScheduledPrompt, type Session, type Snapshot } from "@moguri-dev/sdk";
import { Alert } from "./Alert.tsx";
import { Icon } from "./Icon.tsx";
import { InboxReply, LatestResponse } from "./InboxReply.tsx";
import { SendLaterMenu } from "./TimeMenu.tsx";
import { failure, returnToDraft, sendDraftLater, unsentDrafts, useAfterRender, useInboxKeys, waitingPrompts } from "./inbox.ts";
import { dayTime, upcomingTime } from "./times.tsx";

type Props = { sdk: MoguriSdk; snapshot: Snapshot; editorFor: (session: Session) => DraftEditor; chooseSession: (id: string) => Promise<void> };
const titleOf = (session: Session) => sessionTitle(session, 160, "New chat");
const preview = (value: { text: string; attachments: readonly Attachment[] }) => value.text.trim() || value.attachments.map((attachment) => attachment.path).join(", ");

/** A folder's list beside the opened item. The item stays open while its text changes; `advance` opens the one that took its place. */
function useFolder<Item extends { id: string }>(items: Item[], find: (id: string) => Item | undefined, paused: boolean) {
  const container = useRef<HTMLElement>(null), heading = useRef<HTMLHeadingElement>(null), place = useRef(0), [selectedId, setSelectedId] = useState<string | null>(null);
  const position = items.findIndex((item) => item.id === selectedId), afterRender = useAfterRender();
  if (position >= 0) place.current = position;
  const select = (item: Item | null, focus: "text" | "detail" = "detail") => {
    setSelectedId(item?.id ?? null);
    afterRender(() => {
      const root = container.current;
      (item ? focus === "text" && root?.querySelector<HTMLElement>(".inbox-reply textarea") || root?.querySelector<HTMLElement>(".inbox-detail") : heading.current)?.focus({ preventScroll: true });
      root?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: "nearest" });
    });
  };
  const advance = () => { const others = items.filter((item) => item.id !== selectedId); select(others[Math.min(place.current, others.length - 1)] ?? null); };
  useInboxKeys(container, paused, (key) => {
    if (key === "r") { container.current?.querySelector<HTMLElement>(".inbox-reply textarea")?.focus(); return selectedId !== null; }
    if (key !== "j" && key !== "k" || !items.length) return false;
    const from = position >= 0 ? position : key === "j" ? place.current - 1 : place.current;
    select(items[(from + (key === "j" ? 1 : -1) + items.length) % items.length]!);
    return true;
  });
  return { container, heading, selected: selectedId === null ? undefined : find(selectedId), select, advance };
}
function Folder({ folder, name, title, count, error, empty, notice, rows, children }: {
  folder: Pick<ReturnType<typeof useFolder>, "container" | "heading">; name: string; title: string; count: number; error: string; empty: string; notice?: ReactNode; rows: ReactNode; children: ReactNode;
}) {
  return <section ref={folder.container} className={`inbox-panel${children ? " reading" : ""}`} aria-label={name}>
    <div className="inbox-list"><h2 ref={folder.heading} tabIndex={-1}>{title}</h2>
      {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}{notice}
      {count ? rows : <p className="fine-print">{empty}</p>}</div>
    <div className="inbox-detail" role="group" aria-label={`Selected ${name === "Unsent drafts" ? "draft" : "scheduled prompt"}`} tabIndex={-1}>{children ||
      <div className="inbox-idle"><Icon name="Inbox" /><p>{count ? "Open one to check it." : "Nothing here."}</p></div>}</div>
  </section>;
}
function Row({ id, icon, meta, title, text, current, open }: { id: string; icon: string; meta: ReactNode; title: string; text: string; current: boolean; open: () => void }) {
  return <article className="attention-item unread" data-inbox-item={id} aria-current={current ? "true" : undefined}><Icon name={icon} /><div className="attention-summary">
    <p className="attention-meta">{meta}</p><button type="button" className="quiet attention-title" onClick={open}>{title}</button><p className="attention-text">{text}</p></div></article>;
}

/** Text the user wrote and did not send, in every chat. It is each chat's own draft, not a copy. */
export function DraftsFolder({ sdk, snapshot, editorFor, chooseSession }: Props) {
  const drafts = unsentDrafts(snapshot), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const [discarded, setDiscarded] = useState<{ sessionId: string; text: string; attachments: Attachment[] } | null>(null);
  const folder = useFolder(drafts, (id) => snapshot.sessions.find((session) => session.id === id && session.status !== "archived"), false), session = folder.selected;
  const project = (session: Session) => snapshot.projects.find((project) => project.id === session.projectId)?.name ?? "Chat without a project";
  const act = async (work: () => Promise<void>, fallback: string) => {
    setError(""); setBusy(true);
    try { await work(); } catch (error) { setError(failure(error, fallback)); } finally { setBusy(false); }
  };
  const discard = (session: Session) => act(async () => {
    const editor = editorFor(session), { text, attachments } = editor.getState();
    setDiscarded({ sessionId: session.id, text, attachments });
    editor.edit("", []); await editor.flush(); folder.advance();
  }, "The draft was not discarded.");
  const undo = () => act(async () => {
    const session = snapshot.sessions.find((session) => session.id === discarded?.sessionId);
    if (!session || !discarded) throw new Error("The chat of this draft was removed.");
    const editor = editorFor(session); editor.receive(session.draft);
    const now = editor.getState();
    if (now.text.trim() || now.attachments.length) throw new Error("This chat has a newer draft. Send or discard it before you undo.");
    editor.edit(discarded.text, discarded.attachments); await editor.flush();
    setDiscarded(null); folder.select(session);
  }, "The draft was not restored.");
  const asked = session && snapshot.questions.some((question) => question.id === session.pendingQuestionId && question.status === "open");
  return <Folder folder={folder} name="Unsent drafts" title="Drafts" count={drafts.length} error={error} empty="No drafts. Text you type in a chat and don't send appears here."
    notice={discarded && <p className="fine-print inbox-undo" role="status">Draft discarded. <button type="button" className="quiet" disabled={busy} onClick={() => void undo()}>Undo</button></p>}
    rows={drafts.map((draft) => <Row key={draft.id} id={draft.id} icon="Edit" title={titleOf(draft)} text={preview(draft.draft)} current={draft.id === session?.id} open={() => folder.select(draft)}
      meta={project(draft)} />)}>
    {session && <><header><p className="attention-meta"><span className="attention-triage">Draft</span><span>{project(session)}</span></p><h3>{titleOf(session)}</h3>
      <div className="button-row"><button type="button" onClick={() => void chooseSession(session.id)}>Open chat</button>
        <button type="button" disabled={busy || !preview(session.draft)} onClick={() => void discard(session)}><Icon name="Trash" />Discard</button></div></header>
      <div className="inbox-reading"><LatestResponse session={session} snapshot={snapshot} open={(url) => void window.moguri.openExternal(url).catch((error: unknown) => setError(failure(error, "The link could not be opened.")))} /></div>
      <InboxReply key={session.id} sdk={sdk} session={session} editor={editorFor(session)} draftFolder setError={setError} onReplied={folder.advance}
        blocked={asked ? "The agent waits for an answer. Answer it first, or send this later." : null} /></>}
  </Folder>;
}

const stateLabel = (prompt: ScheduledPrompt) => prompt.status === "blocked" ? "Paused" : prompt.status === "queued" ? "Waiting for this chat's turn" : "Scheduled";
/** Prompts the service sends at their time. This lists the same ones as Automations. */
export function ScheduledFolder({ sdk, snapshot, editorFor, chooseSession, openDrafts }: Props & { openDrafts: () => void }) {
  const prompts = waitingPrompts(snapshot), [error, setError] = useState(""), [busy, setBusy] = useState(false), [timing, setTiming] = useState(false);
  const folder = useFolder(prompts, (id) => prompts.find((prompt) => prompt.id === id), timing), prompt = folder.selected;
  const session = snapshot.sessions.find((session) => session.id === prompt?.sessionId);
  const act = async (work: () => Promise<unknown>, after: () => void) => {
    setError(""); setBusy(true);
    try { await work(); after(); } catch (error) { setError(failure(error, "The scheduled prompt was not changed.")); } finally { setBusy(false); }
  };
  const move = async (prompt: ScheduledPrompt, session: Session, at: string) => {
    const editor = editorFor(session);
    await returnToDraft(sdk, session, editor, prompt);
    try { await sendDraftLater(sdk, editor, at); }
    catch (error) { throw new Error(`${failure(error, "The new time was not saved.")} The prompt is in Drafts now and will not be sent.`); }
  };
  return <Folder folder={folder} name="Scheduled prompts to send" title="Scheduled" count={prompts.length} error={error} empty="Nothing scheduled. Use Send later on a reply or a draft."
    rows={prompts.map((entry) => { const chat = snapshot.sessions.find((session) => session.id === entry.sessionId); return <Row key={entry.id} id={entry.id} icon={entry.status === "blocked" ? "Attention" : "Clock"}
      title={chat ? titleOf(chat) : "Session removed"} text={preview(entry)} current={entry.id === prompt?.id} open={() => folder.select(entry)}
      meta={<><span className="attention-triage">{stateLabel(entry)}</span><time dateTime={entry.dueAt}>{entry.status === "scheduled" ? upcomingTime(entry.dueAt) : dayTime(entry.dueAt)}</time></>} />; })}>
    {prompt && session && <><header><p className="attention-meta"><span className="attention-triage">{stateLabel(prompt)}</span><time dateTime={prompt.dueAt}>{dayTime(prompt.dueAt)}</time></p><h3>{titleOf(session)}</h3>
      <div className="button-row"><button type="button" className="primary" disabled={busy || prompt.status === "queued"} onClick={() => void act(() => sdk.scheduledPrompts.sendNow(prompt.id, prompt.revision), folder.advance)}><Icon name="Send" />Send now</button>
        <SendLaterMenu label="Change time" text="Change time" disabled={busy || prompt.status === "queued"} open={timing} setOpen={setTiming} onSendLater={(at) => void act(() => move(prompt, session, at), folder.advance)} />
        <button type="button" disabled={busy} onClick={() => void act(() => returnToDraft(sdk, session, editorFor(session), prompt), openDrafts)}><Icon name="Edit" />Back to drafts</button>
        <button type="button" onClick={() => void chooseSession(session.id)}>Open chat</button></div></header>
      <div className="inbox-reading">
        {prompt.diagnostic && <p className="inbox-notice" data-triage="failure">{prompt.diagnostic}</p>}
        <p className="inbox-scheduled-text">{prompt.text}</p>
        {prompt.attachments.length > 0 && <p className="fine-print">{prompt.attachments.map((attachment) => attachment.path).join(", ")}</p>}
      </div></>}
  </Folder>;
}
