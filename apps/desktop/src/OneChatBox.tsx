import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore, type ClipboardEvent, type ReactNode, type RefObject } from "react";
import { oneChatCommandProblem, oneChatCommands, pasteLineCount, type Attachment, type DraftEditor, type MoguriSdk, type PendingAttachment, type Session, type Snapshot } from "@moguri-dev/sdk";
import { Alert } from "./Alert.tsx";
import { AnchoredMenu } from "./AnchoredMenu.tsx";
import { AttachmentChip, AttachmentMenu } from "./ContextAttachments.tsx";
import { Icon } from "./Icon.tsx";
import { PendingAttachments, useAttach } from "./use-attach.tsx";

type Run = (action: () => Promise<unknown>) => Promise<void>;
const NO_ATTACHMENTS: Attachment[] = [], NO_PENDING: PendingAttachment[] = [], never = () => () => {}, nothing = () => null;

/** A message box that offers the one chat's slash commands while one is typed and says why another cannot be sent. */
export function CommandBox({ label, value, change, submit, reply = false, rows, placeholder, autoFocus, input, onPaste }: {
  label: string; value: string; change: (text: string) => void; submit: () => void; reply?: boolean; rows: number; placeholder?: string; autoFocus?: boolean;
  input?: RefObject<HTMLTextAreaElement | null>; onPaste?: (event: ClipboardEvent<HTMLTextAreaElement>) => void;
}) {
  const own = useRef<HTMLTextAreaElement>(null), box = input ?? own, list = useId(), [index, setIndex] = useState(0);
  const typed = /^\/\S*$/.test(value) ? value.slice(1) : null;
  const commands = typed === null ? [] : oneChatCommands(reply).filter((command) => command.name.startsWith(typed) && command.name !== typed);
  const chosen = Math.min(index, commands.length - 1), problem = commands.length ? null : oneChatCommandProblem(value, reply);
  useEffect(() => setIndex(0), [typed]);
  const pick = (name: string) => { change(`/${name}${name === "stop" || name === "continue" ? "" : " "}`); box.current?.focus(); };
  return <div className="one-chat-input">
    {commands.length > 0 && <div id={list} className="slash-suggestions" role="listbox" aria-label="Slash commands">{commands.map((command, position) =>
      <button type="button" role="option" key={command.name} id={`${list}-${position}`} tabIndex={-1} aria-selected={position === chosen} ref={position === chosen ? (element) => element?.scrollIntoView({ block: "nearest" }) : undefined}
        onMouseDown={(event) => event.preventDefault()} onClick={() => pick(command.name)}><strong>/{command.name}</strong><span>{command.description}</span></button>)}</div>}
    <textarea ref={box} aria-label={label} autoFocus={autoFocus} rows={rows} placeholder={placeholder} value={value} onChange={(event) => change(event.target.value)} onPaste={onPaste}
      aria-autocomplete="list" aria-controls={commands.length ? list : undefined} aria-activedescendant={commands.length ? `${list}-${chosen}` : undefined}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing || event.keyCode === 229) return;
        if (commands.length && (event.key === "ArrowDown" || event.key === "ArrowUp")) { event.preventDefault(); setIndex((chosen + (event.key === "ArrowDown" ? 1 : -1) + commands.length) % commands.length); return; }
        if (commands.length && (event.key === "Tab" || event.key === "Enter") && !event.shiftKey) { event.preventDefault(); pick(commands[chosen]!.name); return; }
        if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); if (!problem) submit(); }
      }} />
    {problem && <p className="fine-print" role="status">{problem}</p>}
  </div>;
}

/** Files of a message that was sent. */
export function SentAttachments({ sdk, sessionId, attachments }: { sdk: MoguriSdk; sessionId: string; attachments: readonly Attachment[] }) {
  return attachments.length > 0 && <div className="attachment-list">{attachments.map((attachment) => <AttachmentChip key={attachment.id} sdk={sdk} sessionId={sessionId} attachment={attachment} />)}</div>;
}

/** The one chat's draft. Its chat exists only after the first message or file, so until then the text stays in this window. */
export function useOneChatDraft(sdk: MoguriSdk, feed: Session | undefined, editorFor: (session: Session) => DraftEditor) {
  const key = `moguri.one-chat-draft.${sdk.profileId}`, [local, setLocal] = useState(() => localStorage.getItem(key) ?? ""), latest = useRef(local);
  const editor = feed ? editorFor(feed) : null, state = useSyncExternalStore(editor?.subscribe ?? never, editor?.getState ?? nothing);
  const keep = useCallback((text: string) => {
    latest.current = text; setLocal(text);
    try { if (text) localStorage.setItem(key, text); else localStorage.removeItem(key); } catch (error) { console.warn("The one chat draft was not saved:", error instanceof Error ? error.message : error); }
  }, [key]);
  const adopt = useCallback((target: DraftEditor) => {
    if (!latest.current) return;
    const { text } = target.getState();
    target.edit(text ? `${text}\n${latest.current}` : latest.current); keep("");
  }, [keep]);
  useEffect(() => { if (editor) adopt(editor); }, [editor, adopt]);
  useEffect(() => { if (feed) editor?.receive(feed.draft); }, [editor, feed?.draft]);
  const open = async () => {
    if (editor) return editor;
    const id = await sdk.oneChat.open(); await sdk.refresh();
    const session = sdk.getState().snapshot?.sessions.find((entry) => entry.id === id);
    if (!session) throw new Error("The one chat could not be opened. Your text is still here.");
    const opened = editorFor(session); adopt(opened); return opened;
  };
  return { editor, open, text: state?.text || local, attachments: state?.attachments ?? NO_ATTACHMENTS, pending: state?.pendingAttachments ?? NO_PENDING,
    conflict: state?.conflict ?? false, error: state?.error ?? null, edit: (text: string) => { if (editor) editor.edit(text); else keep(text); } };
}
export type OneChatDraft = ReturnType<typeof useOneChatDraft>;

/** One place to type: text, files and the slash commands that travel with a message. */
export function OneChatBox({ sdk, snapshot, feed, draft, run, input, children }: {
  sdk: MoguriSdk; snapshot: Snapshot; feed: Session | undefined; draft: OneChatDraft; run: Run; input: RefObject<HTMLTextAreaElement | null>; children?: ReactNode;
}) {
  const [menu, setMenu] = useState(false), [sending, setSending] = useState(false), button = useRef<HTMLButtonElement>(null);
  const fail = (error: unknown) => void run(async () => { throw error; });
  const { attach, review } = useAttach({ sdk, sessionId: feed?.id ?? "", start: async (source, options) => (await draft.open()).attach(source, options), fail });
  const filled = Boolean(draft.text.trim() || draft.attachments.length || draft.pending.length), ready = filled && !sending && !draft.conflict && !oneChatCommandProblem(draft.text);
  const send = async () => {
    if (!ready) return;
    setSending(true);
    try {
      await run(async () => {
        if (draft.text.trim() === "/stop") { await sdk.oneChat.send("/stop"); draft.edit(""); return; }
        await (await draft.open()).send("auto");
      });
    } finally { setSending(false); }
  };
  const paste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = [...event.clipboardData.files], text = event.clipboardData.getData("text/plain");
    if (files.length) { event.preventDefault(); attach.image(files); return; }
    if (pasteLineCount(text) <= 50) return;
    event.preventDefault();
    const { selectionStart, selectionEnd } = event.currentTarget;
    void run(async () => (await draft.open()).paste(text, selectionStart, selectionEnd));
  };
  return <footer className="one-chat-footer">{!filled && children}
    {draft.attachments.length + draft.pending.length > 0 && feed && <div className="attachment-list">{draft.attachments.map((attachment) => <AttachmentChip key={attachment.id} sdk={sdk} sessionId={feed.id} attachment={attachment}
      remove={async () => { const { editor } = draft; if (!editor) return; const now = editor.getState(); editor.edit(now.text, now.attachments.filter((entry) => entry.id !== attachment.id)); await editor.flush(); }}
      replace={async (data) => (await (await draft.open()).attach({ kind: "image", data, name: attachment.path }, { replace: attachment.id }))[0]} />)}
      <PendingAttachments pending={draft.pending} cancel={(id) => draft.editor?.cancelAttachment(id)} /></div>}
    {draft.error && <Alert as="p" className="inline-error" role="alert">{draft.error}</Alert>}
    {draft.conflict && <div className="button-row"><button type="button" onClick={() => draft.editor?.reload()}>Reload theirs</button><button type="button" onClick={() => void run(async () => { await draft.editor?.keepMine(); })}>Keep mine</button></div>}
    <form onSubmit={(event) => { event.preventDefault(); void send(); }}>
      <button ref={button} type="button" className="icon-button" aria-label="Attach" title="Attach" aria-haspopup="dialog" aria-expanded={menu} onClick={() => menu ? setMenu(false) : void run(async () => { await draft.open(); setMenu(true); })}><Icon name="Plus" /></button>
      <CommandBox label="Message" input={input} rows={3} placeholder="Ask for anything, in any project" value={draft.text} change={draft.edit} submit={() => void send()} onPaste={paste} />
      <button type="submit" className="primary icon-button" aria-label="Send" disabled={!ready}><Icon name="Send" /></button></form>
    {menu && feed && <AnchoredMenu label="Attach" trigger={button} close={() => setMenu(false)} className="queued-attachment-menu">
      <AttachmentMenu sdk={sdk} session={feed} snapshot={snapshot} run={run} attach={attach} close={() => setMenu(false)} /></AnchoredMenu>}
    {review}
  </footer>;
}
