import { useRef, useState, type ComponentProps } from "react";
import { Alert } from "./Alert.tsx";
import { DraftsFolder, ScheduledFolder } from "./InboxDrafts.tsx";
import { AttentionPanel } from "./InboxPanel.tsx";
import { unsentDrafts, waitingPrompts } from "./inbox.ts";

const folders = ["Inbox", "Drafts", "Scheduled"] as const;
type FolderName = typeof folders[number];
const tabId = (name: FolderName) => `inbox-tab-${name.toLowerCase()}`;

/** Inbox and what the user still has to send, like the folders of an email client. */
export function InboxWorkspace(props: ComponentProps<typeof AttentionPanel>) {
  const { sdk, snapshot, editorFor, chooseSession, onDirty } = props;
  const [folder, setFolder] = useState<FolderName>("Inbox"), [error, setError] = useState(""), dirty = useRef(false), index = folders.indexOf(folder);
  const counts: Record<FolderName, number> = { Inbox: 0, Drafts: unsentDrafts(snapshot).length, Scheduled: waitingPrompts(snapshot).length };
  const open = (next: FolderName): boolean => {
    if (next !== folder && dirty.current) { setError("Send or clear your custom answer first. It has not been sent."); return false; }
    setError(""); setFolder(next); return true;
  };
  return <section className="inbox-workspace" aria-label="Inbox folders">
    <div className="pr-pane-tabs" role="tablist" aria-label="Inbox folders" onKeyDown={(event) => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const next = event.key === "Home" ? 0 : event.key === "End" ? folders.length - 1 : (index + (event.key === "ArrowRight" ? 1 : -1) + folders.length) % folders.length;
      if (open(folders[next]!)) event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
    }}>{folders.map((name) => <button key={name} id={tabId(name)} type="button" role="tab" aria-selected={folder === name} tabIndex={folder === name ? 0 : -1} onClick={() => open(name)}>
      {name}{counts[name] > 0 && <span> {counts[name]}</span>}</button>)}</div>
    {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}
    {folder === "Inbox" ? <AttentionPanel {...props} onDirty={(value) => { dirty.current = value; if (!value) setError(""); onDirty(value); }} /> :
      folder === "Drafts" ? <DraftsFolder sdk={sdk} snapshot={snapshot} editorFor={editorFor} chooseSession={chooseSession} /> :
      <ScheduledFolder sdk={sdk} snapshot={snapshot} editorFor={editorFor} chooseSession={chooseSession} openDrafts={() => open("Drafts")} />}
  </section>;
}
