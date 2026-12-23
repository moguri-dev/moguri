import { useEffect, useId, useRef, useState, useSyncExternalStore, type Dispatch, type RefObject, type SetStateAction } from "react";
import { addCapture, AttachmentCaptures, isRecord, type Attachment, type AttachmentOptions, type AttachmentSource, type Command, type DraftEditor, type MoguriSdk, type Session, type Snapshot } from "@moguri-dev/sdk";
import { queuesBehindTurn, useSentInput } from "./sent-input.ts";
import { Alert } from "./Alert.tsx";
import { AnchoredMenu } from "./AnchoredMenu.tsx";
import { AttachmentChip, AttachmentMenu, SESSION_DRAG_TYPE } from "./ContextAttachments.tsx";
import { PendingAttachments, useAttach } from "./use-attach.tsx";
import { CopyButton } from "./CopyButton.tsx";
import { Icon } from "./Icon.tsx";
import { ReorderList } from "./ReorderList.tsx";
import { Tooltip } from "./Tooltip.tsx";
import { usePendingWork } from "./pending-work.ts";
import { registerUnsavedWork } from "./unsaved-work.ts";

type QueueItem = Session["queue"][number];
interface QueueEdit { id: string; text: string; attachments: Attachment[] }
/** What the open editor is still attaching. `finish` waits for all of it except what needs the user's review. */
interface EditCaptures { waiting(): boolean; attachments(): Attachment[]; finish(): Promise<Attachment[]> }
const message = (error: unknown, fallback: string) => error instanceof Error ? error.message : fallback;
const editable = (item: QueueItem) => !item.scheduledPromptId && !item.lifecycle;

/** Queued prompts render like sent prompts with a dashed outline; click one to edit it in place (D48). */
const noEditor = { subscribe: () => () => {}, pending: () => null };
/**
 * With the composer's `editor`, a prompt appears here the moment it is queued or held, before the service acknowledges it,
 * and a prompt that is about to start its turn is shown as sent in the transcript instead of here.
 */
export function Queue({ session: owner, snapshot, command, client, modal, editor }: {
  session: Session; snapshot: Snapshot; command: (command: Command) => Promise<void>; client: MoguriSdk; modal: (open: boolean) => void; editor?: DraftEditor;
}) {
  const pending = useSyncExternalStore(editor?.subscribe ?? noEditor.subscribe, editor ? () => editor.getState().pendingInput : noEditor.pending, editor ? () => editor.getState().pendingInput : noEditor.pending);
  const starting = useSentInput(editor ? pending : null, owner)?.queueItemId ?? null;
  const queuing = pending && queuesBehindTurn(pending, owner) ? pending : null;
  // The queue as the user should see it now; every command still uses the service's own queue and revision.
  const session = starting ? { ...owner, queue: owner.queue.filter((item) => item.id !== starting) } : owner;
  const [expanded, setExpanded] = useState(true), contentId = useId();
  const [edit, setEdit] = useState<QueueEdit | null>(null), [error, setError] = useState(""), [lost, setLost] = useState<string | null>(null);
  const total = session.queue.length + (queuing ? 1 : 0);
  const count = `${total} queued ${total === 1 ? "message" : "messages"}`;
  const latest = useRef({ edit, session }), capturing = useRef<EditCaptures | null>(null);
  latest.current = { edit, session };
  useEffect(() => registerUnsavedWork({
    // An open in-place edit that differs from the queued prompt is saved when the window closes (D51).
    dirty: () => {
      const { edit: current, session: owner } = latest.current, item = current && owner.queue.find((value) => value.id === current.id);
      return Boolean(item && current && (capturing.current?.waiting() || item.text !== current.text || JSON.stringify(item.attachments) !== JSON.stringify(capturing.current?.attachments() ?? current.attachments)));
    },
    save: async () => {
      const attachments = await capturing.current?.finish(), { edit: current, session: owner } = latest.current;
      if (!current) return;
      await client.prompts.edit(owner.id, current.id, current.text, attachments ?? current.attachments, owner.queueRevision);
      setEdit((value) => value?.id === current.id ? null : value);
    },
  }), [client]);
  useEffect(() => {
    if (!edit || session.queue.some((item) => item.id === edit.id)) return;
    // The service claimed or removed the prompt mid-edit; keep the unsaved text visible instead of dropping it.
    setLost(edit.text); setEdit(null);
  }, [edit, session.queue]);
  const sendNow = (item: QueueItem) => {
    setError("");
    void client.prompts.sendNow(session.id, item.id, session.queueRevision).catch((error: unknown) => setError(message(error, "The prompt couldn't be sent now. It stays queued.")));
  };
  if (!total) return null;
  return <section className="queue" aria-label="Message queue">
    <header>
      <button type="button" className="quiet queue-disclosure" aria-label={expanded ? "Hide queued prompts" : "Show queued prompts"}
        aria-description={count} aria-expanded={expanded} aria-controls={contentId} onClick={() => setExpanded((value) => !value)}>
        {count}<Icon name={expanded ? "Down" : "ChevronRight"} />
      </button>
      {!session.turnId && session.queue.some((item) => item.delivery !== "steer") &&
        <Tooltip content="Resume queued work"><button type="button" className="quiet icon-button queue-resume" aria-label="Resume queued work"
          onClick={() => void command({ type: "session.resume", sessionId: session.id })}><Icon name="Play" /></button></Tooltip>}
    </header>
    {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}
    {lost !== null && <Alert as="div" className="inline-error queue-lost" role="alert"><p>This prompt was sent or removed before your edit was saved. Your unsaved text:</p>
      <pre>{lost}</pre><button type="button" className="quiet" onClick={() => setLost(null)}>Dismiss</button></Alert>}
    <div id={contentId} className="queue-content" hidden={!expanded}>
      <ReorderList items={session.queue} scope={`${client.profileId}:queue:${session.id}`} label="Queued prompt order" name={(_item, index) => `queued message ${index + 1}`} disabled={edit !== null}
        change={async (items) => { await client.command({ type: "queue.reorder", sessionId: session.id, expectedRevision: session.queueRevision, messageIds: [...(starting ? [starting] : []), ...items.map((item) => item.id)] }); }}>
        {(item, index) => edit?.id === item.id ?
          <QueuedPromptEditor sdk={client} session={session} snapshot={snapshot} index={index} edit={edit} update={setEdit} capturing={capturing} modal={modal} expanded={expanded}
            close={() => setEdit(null)} /> :
          <QueuedPrompt sdk={client} session={session} item={item} index={index} modal={modal} sendNow={() => sendNow(item)}
            remove={() => void command({ type: "queue.remove", sessionId: session.id, messageId: item.id, expectedRevision: session.queueRevision })}
            edit={editable(item) && edit === null ? () => { setError(""); setEdit({ id: item.id, text: item.text, attachments: item.attachments }); } : undefined} />}
      </ReorderList>
      {queuing && <article className="message user queued-prompt" aria-label={`Queued message ${total}`} aria-busy="true">
        <header><strong>You</strong>{queuing.held && <span className="queue-delivery">Held</span>}</header>
        <div className="queued-prompt-body"><span className="queue-text">{queuing.text || "Attached context"}</span></div>
        {queuing.attachments.length > 0 && <div className="attachment-list">{queuing.attachments.map((attachment) => <span key={attachment.id}>{attachment.path}</span>)}</div>}
      </article>}
    </div>
  </section>;
}

function QueuedPrompt({ sdk, session, item, index, modal, sendNow, remove, edit }: {
  sdk: MoguriSdk; session: Session; item: QueueItem; index: number; modal: (open: boolean) => void;
  sendNow: () => void; remove: () => void; edit?: () => void;
}) {
  const textId = useId(), number = index + 1, steering = item.delivery === "steer" && Boolean(session.turnId) && item.targetTurnId === session.turnId;
  const delivery = item.held ? "Held" : item.delivery === "steer" ? steering ? "Pending steer" : "Unapplied steer" : null;
  const text = <span id={textId} className="queue-text">{item.text || "Attached context"}</span>;
  return <article className="message user queued-prompt" aria-label={`Queued message ${number}`}>
    <header><strong>You</strong>{delivery && <span className="queue-delivery">{delivery}</span>}
      <div className="queue-actions">
        <CopyButton label={`Copy queued message ${number}`} title="Copy" text={item.text} />
        <Tooltip content={steering ? "Already steering the running turn" : session.turnId ? "Send now: steer the running turn" : "Send now"}>
          <button type="button" className="icon-button queue-send-now" aria-label={`Send queued message ${number} now`} disabled={steering} onClick={sendNow}><Icon name="ArrowUp" /></button></Tooltip>
        <Tooltip content="Delete"><button type="button" className="icon-button" aria-label={`Remove queued message ${number}`} onClick={remove}><Icon name="Trash" /></button></Tooltip>
      </div>
    </header>
    {edit ? <button type="button" className="queued-prompt-body" aria-label={`Edit queued message ${number}`} aria-describedby={textId} onClick={edit}>{text}</button> : <div className="queued-prompt-body">{text}</div>}
    {item.attachments.length > 0 && <div className="attachment-list">{item.attachments.map((attachment) =>
      <AttachmentChip key={attachment.id} sdk={sdk} sessionId={session.id} attachment={attachment} onOpenChange={modal} />)}</div>}
  </article>;
}

/** Edits one queued prompt in place. Attachments are staged for this prompt and saved only with Save; nothing is sent. */
function QueuedPromptEditor({ sdk, session, snapshot, index, edit, update, capturing, modal, expanded, close }: {
  sdk: MoguriSdk; session: Session; snapshot: Snapshot; index: number; edit: QueueEdit; update: Dispatch<SetStateAction<QueueEdit | null>>;
  capturing: RefObject<EditCaptures | null>; modal: (open: boolean) => void; expanded: boolean; close: () => void;
}) {
  const [menu, setMenu] = useState(false), [busy, setBusy] = useState(false), [sending, setSending] = useState(false), [error, setError] = useState("");
  const progress = useRef(new Set<() => void>()), failed = useRef(false), lookups = useRef(0), closed = useRef(false);
  const [captures] = useState(() => new AttachmentCaptures(sdk, { sessionId: session.id, queueItemId: edit.id }, () => { setPending(captures.pending); for (const check of progress.current) check(); }));
  const [pending, setPending] = useState(captures.pending), attachments = useRef(edit.attachments);
  const attachButton = useRef<HTMLButtonElement>(null), project = snapshot.projects.find((value) => value.id === session.projectId);
  useEffect(() => { if (!expanded) setMenu(false); }, [expanded]);
  const keep = (next: Attachment[]) => {
    attachments.current = next;
    update((current) => current && current.id === edit.id ? { ...current, attachments: next } : current);
  };
  const fail = (error: unknown) => setError(message(error, "That couldn't be attached. Your edit is preserved."));
  const run = async (work: () => Promise<unknown>) => { setError(""); try { await work(); } catch (error) { fail(error); } };
  const start = async (source: AttachmentSource, options: AttachmentOptions) => {
    if (closed.current) return [];
    setError("");
    const { capture, joined } = captures.start(source, options);
    if (joined) return [];
    try {
      const added = await capture.captured;
      if (capture.cancelled || !added.length) return [];
      keep(addCapture(attachments.current, added, capture.replace));
      return added;
    } catch (error) {
      if (capture.cancelled) return [];
      failed.current = true; throw error;
    } finally { captures.settle(capture); }
  };
  const resolving = async (work: () => Promise<void>) => {
    lookups.current++;
    try { await work(); } catch (error) { if (closed.current) return; failed.current = true; throw error; }
    finally { lookups.current--; for (const check of progress.current) check(); }
  };
  const waiting = (reviews = false) => lookups.current > 0 || captures.pending.some(({ status }) => reviews || status !== "review");
  /** Resolves once nothing is attaching any more: false when something failed. A cancelled attachment is not waited for, and one the user still has to review only with `reviews`. */
  const settled = async (reviews = false) => {
    failed.current = false;
    await new Promise<void>((resolve) => {
      const check = () => { if (!waiting(reviews)) { progress.current.delete(check); resolve(); } };
      progress.current.add(check); check();
    });
    return !failed.current;
  };
  useEffect(() => {
    const owner: EditCaptures = { waiting, attachments: () => attachments.current, finish: async () => {
      if (!await settled()) throw new Error("An attachment of the queued prompt you're editing couldn't be added. Your edit is still open.");
      return attachments.current;
    } };
    capturing.current = owner; closed.current = false;
    // A closed editor's captures must not reach the next edit of the same prompt.
    return () => { closed.current = true; if (capturing.current === owner) capturing.current = null; for (const { id } of captures.pending) captures.cancel(id); };
  }, [captures, capturing]);
  const { attach, reviewing, review } = useAttach({ sdk, sessionId: session.id, start, fail, resolving });
  useEffect(() => { if (!reviewing) return; modal(true); return () => modal(false); }, [reviewing, modal]);
  const save = async () => {
    if (busy) return;
    setBusy(true); setError("");
    // An attachment that fails says so itself; the edit then stays open instead of being saved without it.
    if (!await settled(true)) { setBusy(false); return; }
    setSending(true);
    try { await sdk.prompts.edit(session.id, edit.id, edit.text, attachments.current, session.queueRevision); close(); }
    catch (error) { setError(message(error, "The queued prompt couldn't be saved. Your edit is preserved.")); }
    finally { setBusy(false); setSending(false); }
  };
  // Closing the window waits for this save's answer; otherwise it would save the still-open edit again and conflict with itself.
  usePendingWork(sending);
  const number = index + 1;
  return <div className="message user queued-prompt queued-prompt-editor" aria-label={`Editing queued message ${number}`}
    onKeyDown={(event) => {
      // Keys inside attachment previews, the attach menu or a review dialog belong to them, not to this editor.
      if (event.nativeEvent.isComposing || menu || reviewing || event.target instanceof Element && event.target.closest("dialog, [popover]")) return;
      if (event.key === "Escape") { event.preventDefault(); if (!busy) close(); }
      else if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) { event.preventDefault(); void save(); }
    }}
    onDragOver={(event) => { if (event.dataTransfer.types.includes(SESSION_DRAG_TYPE)) { event.preventDefault(); event.dataTransfer.dropEffect = "copy"; } }}
    onDrop={(event) => {
      if (!event.dataTransfer.types.includes(SESSION_DRAG_TYPE)) return;
      event.preventDefault(); event.stopPropagation();
      const raw = event.dataTransfer.getData(SESSION_DRAG_TYPE);
      void run(async () => {
        const source: unknown = JSON.parse(raw);
        if (!isRecord(source) || source.profileId !== sdk.profileId || typeof source.sessionId !== "string" || source.sessionId === session.id) throw new Error("Drop another session from this profile. No source content was read.");
        void attach.session(source.sessionId);
      });
    }}>
    <textarea autoFocus aria-label="Edit queued message" value={edit.text} disabled={busy}
      onChange={(event) => { const text = event.target.value; update((current) => current && current.id === edit.id ? { ...current, text } : current); }}
      onPaste={(event) => {
        const files = Array.from(event.clipboardData.files);
        if (!files.length) return;
        event.preventDefault();
        setError(""); attach.image(files);
      }}
 />
    {edit.attachments.length + pending.length > 0 && <div className="attachment-list">{edit.attachments.map((attachment) =>
      <AttachmentChip key={attachment.id} sdk={sdk} sessionId={session.id} attachment={attachment} onOpenChange={modal}
        remove={async () => keep(attachments.current.filter((value) => value.id !== attachment.id))}
        replace={async (data) => (await start({ kind: "image", data, name: attachment.path }, { replace: attachment.id }))[0]} />)}
      <PendingAttachments pending={pending} cancel={(id) => captures.cancel(id)} /></div>}
    {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}
    <div className="queued-prompt-editor-actions">
      <Tooltip content="Attach"><button ref={attachButton} type="button" className="icon-button" aria-label={`Attach to queued message ${number}`} aria-haspopup="dialog" aria-expanded={menu}
        disabled={busy} onClick={() => setMenu((value) => !value)}><Icon name="Plus" /></button></Tooltip>
      <Tooltip content="Cancel"><button type="button" className="icon-button queued-prompt-cancel" aria-label={`Cancel editing queued message ${number}`} disabled={busy} onClick={close}><Icon name="Close" /></button></Tooltip>
      <Tooltip content="Save"><button type="button" className="icon-button primary" aria-label={`Save queued message ${number}`} disabled={busy} onClick={() => void save()}><Icon name="Check" /></button></Tooltip>
    </div>
    {menu && expanded && <AnchoredMenu label={`Attach to queued message ${number}`} trigger={attachButton} close={() => setMenu(false)} className="queued-attachment-menu">
      <AttachmentMenu sdk={sdk} session={session} project={project} snapshot={snapshot} run={run} attach={attach} close={() => setMenu(false)} />
    </AnchoredMenu>}
    {review}
  </div>;
}
