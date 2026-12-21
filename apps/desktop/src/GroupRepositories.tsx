import { useEffect, useRef, useState } from "react";
import { githubItemIdentity, type GroupPrOutcome, type GroupRepositoryPr, type MoguriSdk, type Session, type Snapshot } from "@moguri-dev/sdk";
import { Alert } from "./Alert.tsx";
import { GitHubStateIcon, githubStateMark } from "./GitHubPickers.tsx";
import { Icon } from "./Icon.tsx";
import { sessionGithubWritable } from "./github-session.ts";
import { usePendingWork } from "./pending-work.ts";

const count = (value: number, word: string) => `${value} ${word}${value === 1 ? "" : "s"}`;
const publishable = (entry: GroupRepositoryPr) => entry.state === "ready" || entry.state === "open" && entry.behind;

function describe(entry: GroupRepositoryPr): string {
  const pull = entry.pullRequest && `${githubStateMark("pull", { state: entry.pullRequest.state, draft: entry.pullRequest.draft ?? false }).label} #${entry.pullRequest.number}`;
  if (entry.state === "unavailable") return entry.reason ?? "Unavailable";
  if (entry.state === "uncommitted") return ["Uncommitted changes", entry.commits ? count(entry.commits, "commit") : null, pull].filter(Boolean).join(", ");
  if (entry.state === "ready") return `${count(entry.commits, "commit")}, no pull request`;
  if (entry.state === "open") return entry.behind ? `${pull}, new commits not pushed` : pull!;
  return pull ?? "No changes";
}
const outcomeText: Record<GroupPrOutcome["result"], string> = { opened: "draft pull request opened", updated: "new commits pushed", current: "already up to date", unchanged: "no changes", failed: "failed" };

/** Every repository of a Local group chat with its branch, commits and pull request, and one action that opens the missing draft pull requests. */
export function GroupRepositories({ sdk, session, snapshot, selected, select, locked, onDirty }: {
  sdk: MoguriSdk; session: Session; snapshot: Snapshot; selected: string; select: (projectId: string) => void;
  /** An open edit in the selected repository; switching would hide it. */
  locked: boolean; onDirty: (dirty: boolean) => void;
}) {
  const [entries, setEntries] = useState<GroupRepositoryPr[] | null>(null), [loading, setLoading] = useState(false), [error, setError] = useState("");
  const [writing, setWriting] = useState(false), [outcomes, setOutcomes] = useState<GroupPrOutcome[]>([]), reading = useRef<AbortController | null>(null);
  const archived = session.status === "archived", members = session.repositories ?? [];
  const load = async () => {
    reading.current?.abort();
    if (archived) return;
    const controller = reading.current = new AbortController();
    setLoading(true); setError("");
    try { const next = await sdk.sessions.groupPrs(session.id, controller.signal); if (!controller.signal.aborted) setEntries(next); }
    catch (failure) { if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "The repositories' pull requests could not be read."); }
    finally { if (reading.current === controller) setLoading(false); }
  };
  const key = JSON.stringify([session.id, session.turnId, archived, members.map((value) => [value.projectId, value.workspaceId]), (session.prAssociations ?? []).map((value) => [value.scope.url, value.pullRequest.state, value.pullRequest.draft])]);
  useEffect(() => { void load(); return () => reading.current?.abort(); }, [key]);
  const ready = entries?.filter(publishable) ?? [], writable = sessionGithubWritable(session, snapshot);
  const blocked = !writable ? "Use an open chat that is not read-only to change GitHub." : session.turnId ? "Wait for the running turn to end, or stop it." :
    !entries ? "The repositories are still being read." : !ready.length ? "No repository has commits without a pull request." : null;
  return <section className="group-repositories" aria-label="Repositories of this chat" aria-busy={loading || undefined}>
    <header className="panel-toolbar"><strong>Repositories</strong>
      <button type="button" className="icon-button" aria-label="Refresh repositories" title="Refresh repositories" disabled={loading || archived} onClick={() => void load()}><Icon name="Refresh" /></button></header>
    <ul>{members.map((member) => {
      const entry = entries?.find((value) => value.projectId === member.projectId), branch = entry?.branch ?? snapshot.managedWorkspaces.find((value) => value.id === member.workspaceId)?.branch;
      return <li key={member.projectId}><button type="button" aria-pressed={selected === member.projectId} disabled={locked && selected !== member.projectId}
        title={locked && selected !== member.projectId ? "Save or discard your edit first." : undefined} onClick={() => select(member.projectId)}>
        <span className="group-repository-name">{member.name}{entry?.pullRequest && <GitHubStateIcon kind="pull" item={{ state: entry.pullRequest.state, draft: entry.pullRequest.draft ?? false }} />}</span>
        {branch && <code title={branch}>{branch}</code>}
        <small>{entry ? describe(entry) : archived ? "Archived" : loading ? "Reading..." : "Not read yet"}</small></button></li>;
    })}</ul>
    {error && <Alert as="p" role="alert">{error}</Alert>}
    {outcomes.length > 0 && <ul className="group-repository-outcomes" role="status" aria-label="Pull request results">{outcomes.map((outcome) => <li key={outcome.projectId} data-result={outcome.result}>
      <strong>{outcome.name}</strong>: {outcomeText[outcome.result]}{outcome.url && <> <button type="button" className="quiet" onClick={() => {
        void window.moguri.openExternal(outcome.url!).catch((failure: unknown) => setError(failure instanceof Error ? failure.message : "The pull request could not be opened."));
      }} title={outcome.url}>#{githubItemIdentity(outcome.url).number}</button></>}{outcome.reason && ` ${outcome.reason}`}</li>)}</ul>}
    {writing && entries ? <OpenDrafts sdk={sdk} session={session} entries={entries} blocked={session.turnId || !writable ? blocked : null} onDirty={onDirty} close={(result) => {
      setWriting(false); if (result) { setOutcomes(result); void load(); }
    }} /> : <button type="button" disabled={Boolean(blocked)} title={blocked ?? undefined} onClick={() => { setOutcomes([]); setWriting(true); }}>
      <Icon name="PRDraft" />{ready.length && ready.every((entry) => entry.state === "open") ? "Push new commits..." : "Open draft pull requests..."}</button>}
  </section>;
}

function OpenDrafts({ sdk, session, entries, blocked, onDirty, close }: {
  sdk: MoguriSdk; session: Session; entries: GroupRepositoryPr[]; blocked: string | null; onDirty: (dirty: boolean) => void; close: (outcomes?: GroupPrOutcome[]) => void;
}) {
  const [title, setTitle] = useState(""), [body, setBody] = useState(""), [skipped, setSkipped] = useState<string[]>([]);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const chosen = entries.filter((entry) => publishable(entry) && !skipped.includes(entry.projectId)), created = chosen.filter((entry) => entry.state === "ready");
  const waiting = entries.filter((entry) => entry.state === "uncommitted"), dirty = busy || Boolean(title || body);
  usePendingWork(busy);
  useEffect(() => { onDirty(dirty); return () => onDirty(false); }, [dirty, onDirty]);
  const submit = async () => {
    setBusy(true); setError("");
    // Repositories that already have a pull request only get their new commits, so their text is never sent.
    try { close(await sdk.sessions.openGroupPrs(session.id, { title: title.trim() || session.title.slice(0, 256), body, repositories: chosen.map((entry) => ({ repository: entry.projectId })) }, true)); }
    catch (failure) { setError(failure instanceof Error ? failure.message : "The result is unknown. Refresh the repositories before trying again."); setBusy(false); }
  };
  return <form className="github-create" aria-label="Open draft pull requests" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
    <h3>{created.length || !chosen.length ? "Open draft pull requests" : "Push new commits"}</h3>
    {entries.filter(publishable).map((entry) => <label className="check-setting" key={entry.projectId}><input type="checkbox" checked={!skipped.includes(entry.projectId)} disabled={busy}
      onChange={(event) => { const checked = event.target.checked; setSkipped((values) => checked ? values.filter((value) => value !== entry.projectId) : [...values, entry.projectId]); }} />
      {entry.name}: {entry.state === "open" ? `push new commits to #${entry.pullRequest!.number}` : `${count(entry.commits, "commit")} from ${entry.branch} into ${entry.base}`}</label>)}
    {waiting.length > 0 && <p className="fine-print">{waiting.map((entry) => entry.name).join(", ")}: not included, commit or discard the open changes first.</p>}
    {created.length > 0 && <><label className="setting-field">Title<input autoFocus required maxLength={256} value={title} disabled={busy} onChange={(event) => setTitle(event.target.value)} /></label>
      <label className="setting-field">Description<textarea maxLength={60_000} rows={5} value={body} disabled={busy} onChange={(event) => setBody(event.target.value)} /></label>
      <p className="fine-print">Every new pull request gets this title and description, plus links to the others.</p></>}
    {blocked && <p className="fine-print" role="status">{blocked}</p>}
    {error && <Alert as="p" role="alert">{error}</Alert>}
    <div className="button-row"><button className="primary" type="submit" disabled={busy || Boolean(blocked) || !chosen.length || created.length > 0 && !title.trim()}>
      {busy ? "Working..." : created.length ? `Push and open ${count(created.length, "draft")}` : "Push"}</button>
      <button type="button" disabled={busy} onClick={() => close()}>Cancel</button></div>
  </form>;
}
