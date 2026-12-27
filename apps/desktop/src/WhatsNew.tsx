import { useEffect, useState } from "react";
import { releaseNotesUrl } from "@moguri-dev/sdk";
import { parseReleaseNotes, readSeenVersion, saveSeenVersion, whatsNewDue, type ReleaseChange, type ReleaseChanges as Changes } from "./whats-new.ts";
import { bridgeMessage } from "./artifact-problems.ts";

type Notes = { status: "loading" } | { status: "ready"; changes: Changes } | { status: "failed"; error: string };
const openLink = (url: string) => void window.moguri.openExternal(url).catch((error: unknown) => console.error("Moguri release link:", error instanceof Error ? error.message : error));

/** The release notes of one version, read through the main process (cached there after the first read). */
function useReleaseNotes(version: string | null): { notes: Notes; retry: () => void } {
  const [notes, setNotes] = useState<Notes>({ status: "loading" }), [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!version) return;
    let current = true;
    setNotes({ status: "loading" });
    window.moguri.releaseNotes(version).then((value) => { if (current) setNotes({ status: "ready", changes: parseReleaseNotes(value.body) }); })
      .catch((failure: unknown) => {
        const error = bridgeMessage(failure, "The release notes could not be loaded.");
        console.error("Moguri what's new:", version, error);
        if (current) setNotes({ status: "failed", error });
      });
    return () => { current = false; };
  }, [version, attempt]);
  return { notes, retry: () => setAttempt((value) => value + 1) };
}

export function ReleaseChanges({ changes, open }: { changes: Changes; open: (url: string) => void }) {
  const list = (title: string, items: ReleaseChange[]) => items.length > 0 && <><h4>{title}</h4><ul>{items.map((item, index) => <li key={index}>
    {item.url ? <button type="button" className="quiet" aria-label={`Open the pull request for: ${item.text}`} onClick={() => open(item.url!)}>{item.text}</button> : item.text}</li>)}</ul></>;
  if (!changes.added.length && !changes.fixed.length) return <p className="fine-print">These release notes list no separate changes.</p>;
  return <div className="release-changes">{list("New", changes.added)}{list("Fixed", changes.fixed)}</div>;
}

function NotesBody({ version, notes, retry }: { version: string; notes: Notes; retry: () => void }) {
  return <>
    {notes.status === "loading" && <p className="fine-print" role="status">Reading the release notes…</p>}
    {notes.status === "ready" && <ReleaseChanges changes={notes.changes} open={openLink} />}
    {notes.status === "failed" && <p className="fine-print" role="status">{notes.error}</p>}
    <div className="button-row">{notes.status === "failed" && <button type="button" onClick={retry}>Try again</button>}
      <button type="button" className="quiet" onClick={() => openLink(releaseNotesUrl(version))}>Open the full release notes</button></div>
  </>;
}

/** Shown once after the app updates to a newer version (D99). A failed read keeps the banner small and offers the notes on GitHub. */
export function WhatsNewPrompt({ storage = globalThis.localStorage }: { storage?: Pick<Storage, "getItem" | "setItem"> }) {
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    void window.moguri.about().then((about) => {
      if (!current) return;
      const installed = about.desktop.version;
      if (whatsNewDue(readSeenVersion(storage), installed)) setVersion(installed);
      // Recorded as soon as it is known, so the banner is offered once per update even when the app quits before it is dismissed.
      saveSeenVersion(storage, installed);
    }).catch((error: unknown) => console.error("Moguri what's new: the installed version is unknown:", error instanceof Error ? error.message : error));
    return () => { current = false; };
  }, [storage]);
  const { notes, retry } = useReleaseNotes(version);
  if (!version) return null;
  return <section className="whats-new" aria-label="What's new">
    <header><strong>Moguri was updated to {version}</strong>
      <button type="button" className="quiet" aria-label="Dismiss what's new" onClick={() => setVersion(null)}>Dismiss</button></header>
    <NotesBody version={version} notes={notes} retry={retry} />
    <p className="fine-print">Find this again in Settings, About.</p>
  </section>;
}

/** The same notes for the installed version, always reachable from Settings / About. */
export function WhatsNewSettings({ version }: { version: string }) {
  const { notes, retry } = useReleaseNotes(version);
  return <section className="whats-new-settings" aria-label="What's new in this version">
    <h3>What's new in {version}</h3>
    <NotesBody version={version} notes={notes} retry={retry} />
  </section>;
}
