import { useEffect, useRef, useState, type ReactNode } from "react";
import { sessionPullRequestStates, sessionPullRequestUrls, type MoguriSdk, type PullRequestLink, type Session, type Snapshot } from "@moguri-dev/sdk";
import { GitHubStateIcon, githubStateMark } from "./GitHubPickers.tsx";
import { SessionGitHub } from "./SessionGitHub.tsx";
import { LinkedPullRequest } from "./PullRequestView.tsx";
import { PullRequestActions } from "./PullRequestActions.tsx";
import { PrAutomationPanel } from "./PrAutomationSettings.tsx";
import { Alert } from "./Alert.tsx";

export function CodeChangePane({ sdk, session, snapshot, onDirty, chooseSession, changes, openSettings }: {
  sdk: MoguriSdk; session: Session; snapshot: Snapshot; onDirty: (dirty: boolean) => void; chooseSession: (id: string) => Promise<void>; changes: ReactNode;
  openSettings?: () => void;
}) {
  const urls = session.repositories ? [] : sessionPullRequestUrls(session, snapshot), [selected, setSelected] = useState<string | null>(urls[0] ?? null);
  const [linking, setLinking] = useState(false);
  const known = useRef(urls.length), [live, setLive] = useState<Record<string, PullRequestLink>>({});
  const [editing, setEditing] = useState(false), [opening, setOpening] = useState(false), dirty = editing || opening, [detached, setDetached] = useState<{ number: string } | null>(null);
  useEffect(() => { onDirty(dirty); return () => onDirty(false); }, [dirty, onDirty]);
  const linked = selected && urls.includes(selected) ? selected : urls[0] ?? null, shown = useRef(linked);
  // A PR detached elsewhere while something is being typed here stays shown until that edit is saved or discarded, or another PR is chosen.
  const actual = dirty && shown.current && !urls.includes(shown.current) ? shown.current : linked;
  useEffect(() => { shown.current = actual; }, [actual]);
  const detachedNote = detached && <p className="fine-print" role="status">Pull request #{detached.number} was detached from this chat. Nothing changed on GitHub or in the worktree.</p>;
  // A newly linked PR becomes the one shown.
  useEffect(() => { if (urls.length > known.current && known.current > 0) setSelected(urls.at(-1)!); known.current = urls.length; }, [urls.length]);
  if (!actual || linking) return <section aria-label="Session code change" data-session-id={session.id} data-code-change="changes">
    <h2>Code change</h2>
    <p className="fine-print">{actual ? "Pull request linked. It opens here next time; this view keeps the current linking result." : "No pull request is linked yet. Showing this session's bound workspace changes."}</p>
    {!actual && detachedNote}
    {changes}
    {!session.repositories && <details className="code-change-pr-link" open={linking} onToggle={(event) => setLinking(event.currentTarget.open)}>
      <summary>Link or open a pull request</summary>
      {linking && <SessionGitHub sdk={sdk} session={session} snapshot={snapshot} kind="pull" selectedUrl={null} onDirty={setOpening} chooseSession={chooseSession} />}
    </details>}
  </section>;
  return <section aria-label="Session code change" data-session-id={session.id} data-code-change="pull-request">
    <h2 className="sr-only">Code change{urls.length > 1 ? ` (${urls.length} PRs)` : ""}</h2>
    <PullRequestSwitcher urls={urls} states={[...Object.values(live), ...sessionPullRequestStates(session, snapshot).filter((link) => !live[link.url])]} selected={actual} select={(url) => { shown.current = url; setSelected(url); }} />
    <DetachPullRequest key={`detach:${actual}`} sdk={sdk} session={session} snapshot={snapshot} url={actual} editing={dirty} done={setDetached} />
    {detachedNote}
    <LinkedPullRequest key={`${sdk.profileId}:${actual}`} sdk={sdk} session={session} snapshot={snapshot} url={actual} onDirty={setEditing} openSettings={openSettings}
      observed={(item) => { const state = item.state; if (item.number && item.url && (state === "open" || state === "closed" || state === "merged")) setLive((values) => ({ ...values,
        [actual]: { url: actual, repo: item.url!.split("/").slice(3, 5).join("/"), number: item.number!, state, draft: item.draft ?? false, checkedAt: new Date().toISOString(), diagnostic: null } })); }} />
    <details className="code-change-workspace" open><summary>Current workspace changes</summary>{changes}</details>
    <div className="code-change-follow-up">
      <PullRequestActions sdk={sdk} session={session} url={actual} />
      <PrAutomationPanel sdk={sdk} session={session} snapshot={snapshot} url={actual} />
    </div>
    <details className="code-change-pr-link"><summary>{session.prDetached?.length ? "Link or open another pull request" : "Open another pull request"}</summary>
      <SessionGitHub sdk={sdk} session={session} snapshot={snapshot} kind="pull" selectedUrl={null} onDirty={setOpening} chooseSession={chooseSession} createOnly={!session.prDetached?.length} /></details>
    <p className="fine-print">A linked pull request stays with this session until you detach it. Open another one to work on more changes; switch between them above.</p>
  </section>;
}

const pullNumber = (url: string) => /\/pull\/(\d+)/.exec(url)?.[1] ?? "?";
/** Takes the shown PR off this chat, and the choice to do that for every linked PR once it merges. Only Moguri's link changes. */
function DetachPullRequest({ sdk, session, snapshot, url, editing, done }: {
  sdk: MoguriSdk; session: Session; snapshot: Snapshot; url: string; editing: boolean; done: (value: { number: string } | null) => void;
}) {
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), number = pullNumber(url);
  const act = async (operation: () => Promise<unknown>) => {
    setBusy(true); setError("");
    try { await operation(); } catch (failure) { setError(failure instanceof Error ? failure.message : "Nothing was changed."); } finally { setBusy(false); }
  };
  const archived = session.status === "archived";
  return <div className="pr-detach">
    <button type="button" disabled={busy || editing || archived} onClick={() => void act(async () => { await sdk.sessions.detachPr(session.id, url); done({ number }); })}
      title={archived ? "Restore this chat first." : editing ? "Save or discard your edit first." : "Take this pull request off the chat. Nothing changes on GitHub or in the worktree."}>Detach PR #{number}</button>
    <label className="check-setting"><input type="checkbox" role="switch" checked={snapshot.settings.values.interactions.detachMergedPrs === true} disabled={busy}
      onChange={(event) => { const detachMergedPrs = event.target.checked; void act(async () => {
        const settings = sdk.settings.get();
        if (!settings) throw new Error("Settings are not loaded yet. Nothing was changed.");
        await sdk.settings.update({ ...settings.values, interactions: { ...settings.values.interactions, detachMergedPrs } }, settings.revision);
      }); }} />Detach pull requests when they merge</label>
    {error && <Alert as="p" role="alert">{error}</Alert>}
  </div>;
}

/** The session's pull requests as tabs with their live state; every linked PR stays listed until it is detached. */
function PullRequestSwitcher({ urls, states, selected, select }: { urls: string[]; states: PullRequestLink[]; selected: string; select: (url: string) => void }) {
  return <div className="pr-switcher" role="tablist" aria-label="Session pull requests">{urls.map((url) => {
    const link = states.find((value) => value.url === url), number = pullNumber(url);
    const verified = link && !link.diagnostic && link.state !== "unknown" && !(link.state === "open" && link.draft == null);
    const state = verified ? githubStateMark("pull", { state: link.state, draft: link.draft ?? false }).label : "State not verified yet";
    return <button key={url} type="button" role="tab" aria-selected={url === selected} aria-label={`Pull request #${number}, ${state.toLowerCase()}`} title={url} onClick={() => select(url)}>
      {verified ? <GitHubStateIcon kind="pull" item={{ state: link.state, draft: link.draft ?? false }} /> : <span className="github-state" data-github-state="unknown" aria-hidden="true">?</span>}PR #{number}</button>;
  })}</div>;
}
