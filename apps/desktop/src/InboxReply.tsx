import { lazy, Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { sentPromptText, sessionTitle, type DraftEditor, type MoguriSdk, type Session, type Snapshot } from "@moguri-dev/sdk";
import { Icon } from "./Icon.tsx";
import { SendLaterMenu } from "./TimeMenu.tsx";
import { failure, sendDraftLater } from "./inbox.ts";
import { sessionRepository } from "./reference-links.ts";

const RichMessage = lazy(() => import("./RichMessage.tsx"));

/** What the user last asked, folded, and what the agent last said. */
export function LatestResponse({ session, snapshot, messageId = null, open }: { session: Session; snapshot: Snapshot; messageId?: string | null; open: (url: string) => void }) {
  const said = session.messages.filter((message) => message.role === "assistant" && message.text.trim());
  const reply = messageId && said.find((message) => message.id === messageId) || said.at(-1);
  const prompt = session.messages.findLast((message) => message.role === "user"), asked = prompt ? sentPromptText(prompt) : "";
  const repository = useMemo(() => sessionRepository(session, snapshot), [session, snapshot]);
  return <>
    {asked && <details className="inbox-prompt"><summary>{asked}</summary><p>{asked}</p></details>}
    {reply && <div className="markdown" role="article" aria-label="Latest response"><Suspense fallback={<p>{reply.text}</p>}><RichMessage text={reply.text} repository={repository} openLink={open} /></Suspense></div>}
  </>;
}

/** A plain reply that shares the chat's own draft, so text typed in either place is never lost. */
export function InboxReply({ sdk, session, editor, draftFolder = false, blocked = null, onReplying, onReplied, setError }: {
  sdk: MoguriSdk; session: Session; editor: DraftEditor; draftFolder?: boolean; blocked?: string | null;
  onReplying?: (sending: boolean) => void; onReplied: () => void; setError: (message: string) => void;
}) {
  const draft = useSyncExternalStore(editor.subscribe, editor.getState, editor.getState), [sending, setSending] = useState(false), [timing, setTiming] = useState(false);
  const mounted = useRef(true), title = sessionTitle(session, 160, "New chat");
  // Only the open chat follows its saved draft by itself; here another client may have changed it.
  useEffect(() => { editor.receive(session.draft); }, [session.draft.revision, editor]);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const command = /^[/!]/.test(draft.text), ready = Boolean(draft.text.trim() || draft.attachments.length || draft.pendingAttachments.length) && !command && !draft.conflict && !sending;
  const deliver = async (work: () => Promise<unknown>) => {
    if (!ready) return;
    setSending(true); setError(""); onReplying?.(true);
    // The next entry may already be open: sending settles this one, and the user can move on while it is sent.
    try { await work(); if (mounted.current) onReplied(); }
    catch (error) { if (mounted.current) onReplying?.(false); setError(`${title}: ${failure(error, "the message was not sent.")}`); }
    finally { setSending(false); }
  };
  const send = () => { if (!blocked) void deliver(() => editor.send("auto")); };
  return <form className="inbox-reply" onSubmit={(event) => { event.preventDefault(); send(); }}>
    <textarea rows={draftFolder ? 5 : 2} aria-label={`${draftFolder ? "Draft for" : "Reply to"} ${title}`} placeholder="Reply to the agent..." value={draft.text} readOnly={sending} aria-describedby="inbox-reply-hint"
      onChange={(event) => editor.edit(event.target.value)} onKeyDown={(event) => {
        if (event.key === "Escape") { event.preventDefault(); event.currentTarget.closest<HTMLElement>(".inbox-detail")?.focus(); return; }
        if (event.key !== "Enter" || event.nativeEvent.isComposing || event.keyCode === 229 || event.shiftKey || event.altKey) return;
        event.preventDefault(); send();
      }} />
    <div className="inbox-reply-actions"><span id="inbox-reply-hint" className="fine-print">{command ? "Open the chat to run commands." : draft.conflict ? "This draft changed elsewhere. Open the chat to choose a version." : blocked ??
      (draft.attachments.length ? `${draft.attachments.length} attached in the chat will be sent too.` : "Enter sends and opens the next one.")}</span>
      <div>{session.kind !== "metachat" && <SendLaterMenu label="Send later" text="Send later" disabled={!ready} open={timing} setOpen={setTiming} onSendLater={(at) => void deliver(() => sendDraftLater(sdk, editor, at))} />}
        <button type="submit" className="primary" disabled={!ready || Boolean(blocked)} aria-busy={sending || undefined}><Icon name="Send" />{draftFolder ? "Send" : "Reply and next"}</button></div></div>
  </form>;
}
