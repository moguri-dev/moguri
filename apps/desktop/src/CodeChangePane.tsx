import { useEffect, useRef, useState, type ReactNode } from "react";
import { repositoryPullRequests, sessionPullRequestStates, sessionPullRequestUrls, type MoguriSdk, type PullRequestLink, type Session, type Snapshot } from "@moguri-dev/sdk";
import { PullRequestMark } from "./PullRequestMark.tsx";
import { chatPullRequests, newestPullRequests, pullRequestMark } from "./pr-marks.ts";
import { GithubCardView, useGithubCard } from "./GithubCard.tsx";
import { Tooltip } from "./Tooltip.tsx";
import { recordPullRequestRead, usePullRequestReads } from "./pull-request-reads.ts";
import { SessionGitHub } from "./SessionGitHub.tsx";
import { LinkedPullRequest } from "./PullRequestView.tsx";
import { PullRequestActions } from "./PullRequestActions.tsx";
import { PrAutomationPanel } from "./PrAutomationSettings.tsx";
import { Alert } from "./Alert.tsx";
import { GroupRepositories } from "./GroupRepositories.tsx";
import { useSessionRepository } from "./RepositoryPicker.tsx";
import { sessionGithubScope } from "./github-session.ts";
import { ReviewPanel } from "./ReviewPanel.tsx";

interface CodeChangeProps {
  sdk: MoguriSdk; session: Session; snapshot: Snapshot; onDirty: (dirty: boolean) => void; chooseSession: (id: string) => Promise<void>;
  /** The workspace changes of the chat, or of one repository of a group chat. */
  changes: (repository?: string) => ReactNode; openSettings?: () => void; chooseReviewModel?: () => void;
}
export function CodeChangePane(props: CodeChangeProps) {
  return props.session.repositories && props.session.controls.env === "Local" ? <GroupCodeChange {...props} /> : <RepositoryCodeChange {...props} />;
}

/** A group chat's repositories with their own branch, changes and pull requests, one shown at a time. */
function GroupCodeChange(props: CodeChangeProps) {
  const { sdk, session, snapshot, onDirty } = props, [chosen, choose] = useSessionRepository(session);
  const [editing, setEditing] = useState(false), [publishing, setPublishing] = useState(false), shown = useRef(chosen);
  // Files and Terminal share this choice; an edit that is still open here keeps its own repository until it is saved or discarded.
  const repository = editing ? shown.current : chosen;
  useEffect(() => { shown.current = repository; }, [repository]);
  useEffect(() => { onDirty(editing || publishing); return () => onDirty(false); }, [editing, publishing, onDirty]);
  return <>
    <GroupRepositories sdk={sdk} session={session} snapshot={snapshot} selected={repository} select={choose} locked={editing} onDirty={setPublishing} />
    {repository ? <RepositoryCodeChange key={repository} {...props} repository={repository} onDirty={setEditing} /> :
      <p className="fine-print">Choose a repository to see its changes and pull request.</p>}
  </>;
}

function RepositoryCodeChange({ sdk, session, snapshot, onDirty, chooseSession, changes: readChanges, openSettings, chooseReviewModel, repository }: CodeChangeProps & { repository?: string }) {
  const urls = repository ? repositoryPullRequests(session, repository).map((link) => link.url) : session.repositories ? [] : chatPullRequests(session, snapshot);
  const changes = readChanges(repository), name = session.repositories?.find((value) => value.projectId === repository)?.name;
  // Reviews read one Local project checkout (D126); group, Remote and Sandbox chats have none.
  const review = !session.repositories && session.controls.env === "Local" && session.projectId ? <ReviewPanel key={`${sdk.profileId}:${session.id}`} sdk={sdk} session={session} snapshot={snapshot} chooseModel={chooseReviewModel} /> : null;
  const linkable = !session.repositories || Boolean(sessionGithubScope(session, repository)), [selected, setSelected] = useState<string | null>(urls[0] ?? null);
  const [linking, setLinking] = useState(false);
  // The PR view's own reads by URL. The newest of these and the polled observations is the one state this pane and the sidebar show.
  const known = useRef(urls.length), viewed = usePullRequestReads(sdk.profileId);
  const polled = sessionPullRequestStates(session, snapshot), states = newestPullRequests(polled, urls.flatMap((url) => viewed.get(url) ?? []));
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
    <p className="fine-print">{actual ? "Pull request linked. It opens here next time; this view keeps the current linking result." : `No pull request is linked${name ? ` for ${name}` : ""} yet. Showing ${name ? "its" : "this session's bound"} workspace changes.`}</p>
    {!actual && detachedNote}
    {changes}
    {review}
    {linkable && <details className="code-change-pr-link" open={linking} onToggle={(event) => setLinking(event.currentTarget.open)}>
      <summary>Link or open a pull request</summary>
      {linking && <SessionGitHub sdk={sdk} session={session} snapshot={snapshot} kind="pull" selectedUrl={null} onDirty={setOpening} chooseSession={chooseSession} repository={repository} />}
    </details>}
  </section>;
  return <section aria-label="Session code change" data-session-id={session.id} data-code-change="pull-request">
    <h2 className="sr-only">Code change{urls.length > 1 ? ` (${urls.length} PRs)` : ""}</h2>
    <PullRequestSwitcher sdk={sdk} urls={urls} states={states} selected={actual} select={(url) => { shown.current = url; setSelected(url); }} />
    {detachedNote}
    <LinkedPullRequest key={`${sdk.profileId}:${actual}`} sdk={sdk} session={session} snapshot={snapshot} url={actual} onDirty={setEditing} openSettings={openSettings} repository={repository}
      observation={polled.find((link) => link.url === actual) ?? null} observed={(link) => recordPullRequestRead(sdk.profileId, link)} />
    <details className="code-change-workspace" open><summary>Current {name ?? "workspace"} changes</summary>{changes}</details>
    {review}
    <div className="code-change-follow-up">
      <PullRequestActions sdk={sdk} session={session} projectId={repository ?? session.projectId} url={actual} />
      <PrAutomationPanel sdk={sdk} session={session} snapshot={snapshot} url={actual} />
      {(repository ? repositoryPullRequests(session, repository).map((link) => link.url) : sessionPullRequestUrls(session, snapshot)).includes(actual) &&
        <DetachPullRequest key={`detach:${actual}`} sdk={sdk} session={session} snapshot={snapshot} url={actual} editing={dirty} done={setDetached} />}
    </div>
    <details className="code-change-pr-link"><summary>{session.prDetached?.length ? "Link or open another pull request" : "Open another pull request"}</summary>
      <SessionGitHub sdk={sdk} session={session} snapshot={snapshot} kind="pull" selectedUrl={null} onDirty={setOpening} chooseSession={chooseSession} createOnly={!session.prDetached?.length} repository={repository} /></details>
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

/** The session's pull requests as a list with title and newest known state; every linked PR stays listed until it is detached. */
function PullRequestSwitcher({ sdk, urls, states, selected, select }: { sdk: MoguriSdk; urls: string[]; states: PullRequestLink[]; selected: string; select: (url: string) => void }) {
  const list = useRef<HTMLDivElement>(null);
  return <div className="pr-switcher-box">
    {urls.length > 1 && <h3>{urls.length} pull requests</h3>}
    <div ref={list} className="pr-switcher" role="tablist" aria-label="Session pull requests" aria-orientation="vertical" data-several={urls.length > 1 || undefined} onKeyDown={(event) => {
      const step = event.key === "ArrowDown" || event.key === "ArrowRight" ? 1 : event.key === "ArrowUp" || event.key === "ArrowLeft" ? -1 : 0;
      if (!step || urls.length < 2) return;
      event.preventDefault();
      const next = (urls.indexOf(selected) + step + urls.length) % urls.length;
      select(urls[next]!); list.current?.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus();
    }}>{urls.map((url) => <PullRequestTab key={url} sdk={sdk} url={url} link={states.find((value) => value.url === url)} selected={url === selected} several={urls.length > 1} select={() => select(url)} />)}</div>
  </div>;
}
function PullRequestTab({ sdk, url, link, selected, several, select }: { sdk: MoguriSdk; url: string; link: PullRequestLink | undefined; selected: boolean; several: boolean; select: () => void }) {
  // One PR shows its title right below, so only a list needs to read them.
  const { card } = useGithubCard(sdk, several ? url : null), number = pullNumber(url);
  const mark = pullRequestMark(link ?? (card?.kind === "pull" ? { url, number: card.number, state: card.state, draft: card.draft ?? false, diagnostic: null, ...(card.checks ? { checks: card.checks } : {}) } as PullRequestLink : undefined));
  return <Tooltip content={<GithubCardView sdk={sdk} url={url} delay={250} />}>
    <button type="button" role="tab" aria-selected={selected} tabIndex={selected ? 0 : -1} aria-label={`Pull request #${number}, ${mark.label.toLowerCase()}`} onClick={select}>
      <PullRequestMark mark={mark} /><span className="pr-switcher-number">PR #{number}</span>{several && card && <span className="pr-switcher-title">{card.title}</span>}</button></Tooltip>;
}

/** The pull requests a chat without a project opened from its own commands. There is no folder to compare, so only the pull requests show. */
export function LooseCodeChange({ sdk, session, snapshot }: { sdk: MoguriSdk; session: Session; snapshot: Snapshot }) {
  const urls = chatPullRequests(session, snapshot).toReversed(), [chosen, choose] = useState<string | null>(null), selected = chosen && urls.includes(chosen) ? chosen : urls[0];
  if (!selected) return null;
  return <section aria-label="Session code change" data-session-id={session.id} data-code-change="pull-request">
    <h2 className="sr-only">Code change</h2>
    <PullRequestSwitcher sdk={sdk} urls={urls} states={sessionPullRequestStates(session, snapshot)} selected={selected} select={choose} />
    <GithubCardView key={selected} sdk={sdk} url={selected} full />
    <p className="fine-print">This chat has no project, so its file changes are not shown. Move it to a project to review and merge here.</p>
  </section>;
}
