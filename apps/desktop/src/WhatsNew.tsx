import { useEffect, useRef, useState } from "react";
import { releaseNotesUrl } from "@moguri-dev/sdk";
import { Alert } from "./Alert.tsx";
import { Icon } from "./Icon.tsx";
import { useAutoClose } from "./use-auto-close.ts";
import { changeSummary, compareVersions, parseReleaseNotes, readPreviousVersion, readSeenVersion, savePreviousVersion, saveSeenVersion, whatsNewDue, type ReleaseChange, type ReleaseChanges as Changes } from "./whats-new.ts";
import { bridgeMessage } from "./artifact-problems.ts";

interface Release { version: string; changes: Changes }
type Notes = { status: "loading" } | { status: "ready"; releases: Release[]; complete: boolean } | { status: "failed"; error: string };
const openLink = (url: string) => void window.moguri.openExternal(url).catch((error: unknown) => console.error("Moguri release link:", error instanceof Error ? error.message : error));

/** The version installed before this one, when it is known and older. */
const previousOf = (storage: Pick<Storage, "getItem">, version: string): string | null => {
  const previous = readPreviousVersion(storage);
  return previous && (compareVersions(version, previous) ?? 0) > 0 ? previous : null;
};
/** The changes of `version`, or of every release after `previous` up to it. Read through the main process. */
function useReleaseNotes(version: string | null, previous: string | null): { notes: Notes; retry: () => void } {
  const [notes, setNotes] = useState<Notes>({ status: "loading" }), [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!version) return;
    let current = true;
    setNotes({ status: "loading" });
    (previous ? window.moguri.releaseRange(previous, version) : window.moguri.releaseNotes(version).then((value) => ({ releases: [value], complete: true })))
      .then(({ releases, complete }) => { if (current) setNotes({ status: "ready", complete, releases: releases.map((value) => ({ version: value.version, changes: parseReleaseNotes(value.body) })) }); })
      .catch((failure: unknown) => {
        const error = bridgeMessage(failure, "The release notes could not be loaded.");
        console.error("Moguri what's new:", version, error);
        if (current) setNotes({ status: "failed", error });
      });
    return () => { current = false; };
  }, [version, previous, attempt]);
  return { notes, retry: () => setAttempt((value) => value + 1) };
}

export function ReleaseChanges({ changes, open }: { changes: Changes; open: (url: string) => void }) {
  const list = (title: string, items: ReleaseChange[]) => items.length > 0 && <><h4>{title}</h4><ul>{items.map((item, index) => <li key={index}>
    {item.text}{item.url && <>{" "}<button type="button" className="link-button" aria-label={`Open the pull request for: ${item.text}`} onClick={() => open(item.url!)}>#{item.url.split("/").at(-1)}</button></>}</li>)}</ul></>;
  if (!changes.added.length && !changes.fixed.length) return <p className="fine-print">These release notes list no separate changes.</p>;
  return <div className="release-changes">{list("New", changes.added)}{list("Fixed", changes.fixed)}</div>;
}

function NotesBody({ version, notes, retry }: { version: string; notes: Notes; retry: () => void }) {
  return <>
    {notes.status === "loading" && <p className="fine-print" role="status">Reading the release notes…</p>}
    {notes.status === "failed" && <><p role="status">{notes.error}</p>
      <div className="button-row"><button type="button" onClick={retry}>Try again</button><button type="button" onClick={() => openLink(releaseNotesUrl(version))}>Read them on GitHub</button></div></>}
    {notes.status === "ready" && notes.releases.map((release) => <section className="release-entry" key={release.version} aria-label={`Moguri ${release.version}`}>
      <header><h3>{release.version}</h3><button type="button" className="link-button" aria-label={`Release notes of ${release.version} on GitHub`} onClick={() => openLink(releaseNotesUrl(release.version))}>On GitHub</button></header>
      <ReleaseChanges changes={release.changes} open={openLink} />
    </section>)}
    {notes.status === "ready" && !notes.releases.length && <p role="status">GitHub lists no releases between these versions.</p>}
    {notes.status === "ready" && !notes.complete && <p className="fine-print">Older releases are on GitHub.</p>}
  </>;
}

/** Shown once after the app updates to a newer version (D99, D111). It closes by itself; the page behind it stays reachable. */
export function WhatsNewPrompt({ open, storage = globalThis.localStorage }: { open: () => void; storage?: Pick<Storage, "getItem" | "setItem"> }) {
  const [version, setVersion] = useState<string | null>(null), banner = useRef<HTMLElement>(null);
  useEffect(() => {
    let current = true;
    void window.moguri.about().then((about) => {
      if (!current) return;
      const installed = about.desktop.version, seen = readSeenVersion(storage);
      if (seen && whatsNewDue(seen, installed)) { savePreviousVersion(storage, seen); setVersion(installed); }
      // Recorded as soon as it is known, so the banner is offered once per update even when the app quits before it is dismissed.
      saveSeenVersion(storage, installed);
    }).catch((error: unknown) => console.error("Moguri what's new: the installed version is unknown:", error instanceof Error ? error.message : error));
    return () => { current = false; };
  }, [storage]);
  const previous = version ? previousOf(storage, version) : null, { notes } = useReleaseNotes(version, previous), close = () => setVersion(null);
  const leaving = useAutoClose(banner, version, close);
  if (!version) return null;
  const summary = notes.status === "ready" ? changeSummary(notes.releases.map((release) => release.changes)) : null;
  return <section ref={banner} className="banner-row app-banner" role="region" aria-label="What's new" data-leaving={leaving || undefined}>
    <p><strong>Moguri was updated to {version}</strong> {summary ? `${summary}${previous ? ` since ${previous}` : ""}.` : previous ? `You had ${previous} before.` : ""}</p>
    <div className="banner-actions"><button type="button" className="primary" onClick={() => { close(); open(); }}>See what's new</button>
      <button type="button" className="icon-button" aria-label="Dismiss what's new" title="Dismiss" onClick={close}><Icon name="Close" /></button></div>
  </section>;
}

/** Every change between the version installed before and this one. Without an earlier version, the changes of this one. */
export function WhatsNewPage({ storage = globalThis.localStorage }: { storage?: Pick<Storage, "getItem"> }) {
  const [version, setVersion] = useState<string | null>(null), [error, setError] = useState("");
  useEffect(() => {
    let current = true;
    window.moguri.about().then((about) => { if (current) setVersion(about.desktop.version); })
      .catch((failure: unknown) => { if (current) setError(bridgeMessage(failure, "The installed version could not be read.")); });
    return () => { current = false; };
  }, []);
  const previous = version ? previousOf(storage, version) : null, { notes, retry } = useReleaseNotes(version, previous);
  if (error) return <Alert as="p" className="inline-error" role="alert">{error}</Alert>;
  return <div className="whats-new-page">
    {version && <p>{previous ? `Everything that changed from ${previous} to ${version}.` : `What changed in ${version}.`}</p>}
    {version && <NotesBody version={version} notes={notes} retry={retry} />}
  </div>;
}
