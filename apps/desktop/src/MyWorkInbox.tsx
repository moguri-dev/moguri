import { useEffect, useId, useRef, useState } from "react";
import type { MoguriSdk, MyWorkEntry, MyWorkFilters, MyWorkResponse, MyWorkSourcePreview, Snapshot } from "@moguri-dev/sdk";
import { useLiveQuery } from "@moguri-dev/sdk/react";
import { Alert } from "./Alert.tsx";
import { LoadStatus } from "./DashboardLoad.tsx";
import { PullRequestReview, type PullRequestReviewTarget } from "./PullRequestReview.tsx";
import { dayTime } from "./times.tsx";

type Followup = Extract<MyWorkResponse, { type: "my_work.followup" }>;
const labels = { "open-pr": "Open PR", "pending-review": "Review requested", "failed-ci": "Failed CI", "unresolved-thread": "Unresolved threads" } as const;
const freshnessLabels = { fresh: "Up to date", stale: "Out of date", partial: "Incomplete", unobserved: "Not checked yet" } as const;
const PAGE = 30;
const at = (time: string | null) => time ? dayTime(time) : "not checked";
const short = (head: string | null) => head?.slice(0, 12) ?? "unknown commit";

export function MyWorkInbox({ sdk, snapshot, connected, openSession, initialItemId, initialFilters, projectId, chooseReviewModel, onDirty }: {
  sdk: MoguriSdk; snapshot: Snapshot; connected: boolean; openSession: (id: string) => Promise<void>;
  initialItemId?: string | null; initialFilters?: MyWorkFilters; projectId?: string; chooseReviewModel?: () => void; onDirty?: (dirty: boolean) => void;
}) {
  const [filters, setFilters] = useState<MyWorkFilters>({}), [offset, setOffset] = useState(0);
  const [error, setError] = useState(""), [notice, setNotice] = useState(""), [busy, setBusy] = useState(false);
  const [configurationProject, setConfigurationProject] = useState(""), [workspace, setWorkspace] = useState("");
  const [preview, setPreview] = useState<MyWorkSourcePreview | null>(null), [followup, setFollowup] = useState<{ sourceId: string; value: Followup } | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(initialItemId ?? null), [sourceId, setSourceId] = useState("");
  const [reviewing, setReviewing] = useState<PullRequestReviewTarget | null>(null);
  const [original, setOriginal] = useState<Extract<MyWorkResponse, { type: "my_work.read" }> | null>(null);
  const [moreFilters, setMoreFilters] = useState(false), moreId = useId();
  const heading = useRef<HTMLHeadingElement>(null), focused = useRef<string | null>(null);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const key = JSON.stringify([sdk.profileId, filters, offset, projectId, snapshot.myWorkSources, snapshot.policy.revision,
    snapshot.settings.permissionRevision, snapshot.projectConfigurations.map((value) => [value.projectId, value.revision])]);
  const query = useLiveQuery(sdk, key, (signal) => sdk.myWork.query({ ...filters, ...(projectId ? { projectId } : {}) }, { offset, signal }), {
    changed: JSON.stringify([snapshot.myWorkRefreshes.map((record) => [record.id, record.revision]), snapshot.githubOperations.map((record) => [record.id, record.revision])]), enabled: connected });
  const data = query.value;
  const refreshing = snapshot.myWorkRefreshes.find((record) => record.status === "running");
  const selected = data?.entries.find((entry) => entry.id === selectedId);
  useEffect(() => {
    if (!initialItemId && initialFilters === undefined) return;
    setSelectedId(initialItemId ?? initialFilters?.itemId ?? null);
    setFilters(initialItemId ? { itemId: initialItemId, state: "all" } : initialFilters ?? {}); setOffset(0);
    setSourceId(""); setFollowup(null); setOriginal(null);
  }, [sdk, initialItemId, initialFilters]);
  useEffect(() => {
    onDirty?.(preview !== null || followup !== null);
    return () => onDirty?.(false);
  }, [onDirty, preview, followup]);
  useEffect(() => {
    if (selected && focused.current !== selected.id && heading.current) { focused.current = selected.id; heading.current.focus(); }
  }, [selected]);
  const change = (patch: Partial<MyWorkFilters>) => { setFilters((value) => ({ ...value, ...patch, itemId: undefined })); setOffset(0); setFollowup(null); };
  const run = async (action: () => Promise<void>) => {
    setBusy(true); setError(""); setNotice("");
    try { await action(); }
    catch (error) { setError(error instanceof Error ? error.message : "That didn't work. Nothing was changed."); }
    finally { setBusy(false); }
  };
  const choose = (entry: MyWorkEntry) => {
    setSelectedId(entry.id); setSourceId(entry.associations.length === 1 ? entry.associations[0]!.source.id : "");
    setFollowup(null); setOriginal(null);
  };
  const sources = snapshot.myWorkSources, repositories = [...new Set(sources.filter((source) => source.enabled).map((source) => source.repository))];
  const accounts = [...new Map(sources.filter((source) => source.enabled).map((source) => [source.accountId, source.account])).entries()];
  const currentSourceId = sourceId || (selected?.associations.length === 1 ? selected.associations[0]!.source.id : "");
  const related = selected?.associations.flatMap((association) => association.sessionIds.map((id) => ({ id, sourceId: association.source.id })))
    .filter((value, index, all) => all.findIndex((other) => other.id === value.id) === index) ?? [];
  // The review belongs to the PR in one project, so a PR found through several projects offers each.
  const reviewProjects = snapshot.projects.filter((project) => selected?.associations.some((association) => association.source.binding.projectId === project.id));
  const enabled = sources.filter((source) => source.enabled), checked = data?.sources.flatMap((state) => state.observedAt ?? []).sort().at(-1) ?? null;
  const outdated = data?.sources.filter((state) => state.source.enabled && state.freshness !== "fresh" || state.diagnostic) ?? [];
  const extraFilters = [filters.repository, filters.accountId, filters.state && filters.state !== "open", filters.freshness].filter(Boolean).length;
  const repositoryPanel = <details className="my-work-sources"><summary>{sources.length ? `Repositories (${enabled.length})` : "Add a repository to see its PRs, reviews and failed checks"}</summary>
      <p className="fine-print">Moguri only reads the repositories you add, with the account gh uses for them.</p>
      <div className="my-work-source-form">
        <label>Project<select aria-label="My Work source project" disabled={busy} value={configurationProject} onChange={(event) => { setConfigurationProject(event.target.value); setWorkspace(""); setPreview(null); }}>
          <option value="">Choose a project</option>{snapshot.projects.map((project) => <option value={project.id} key={project.id}>{project.name}</option>)}</select></label>
        <label>Folder<select aria-label="My Work source workspace" disabled={busy} value={workspace} onChange={(event) => { setWorkspace(event.target.value); setPreview(null); }}>
          <option value="">Project checkout</option>{snapshot.managedWorkspaces.filter((value) => value.projectId === configurationProject && value.status !== "removed").map((value) =>
            <option value={value.id} key={value.id}>{value.branch} / {value.path}</option>)}</select></label>
        <button type="button" disabled={!configurationProject || busy || !connected} onClick={() => void run(async () => {
          const value = await sdk.myWork.previewSource({ env: "Local", projectId: configurationProject, ...(workspace ? { workspaceId: workspace } : {}) }); setPreview(value.preview);
        })}>Review</button>
      </div>
      {preview && <section className="github-write-review" aria-label="Reviewed My Work source">
        <strong>{preview.source.repository} / {preview.source.accountId}</strong><code>{preview.source.binding.root.root}</code>
        <p className="fine-print">{preview.warning}</p><div className="button-row">
          <button type="button" className="primary" disabled={busy || !connected} onClick={() => void run(async () => {
            await sdk.myWork.configure(preview, true); setPreview(null); setNotice("Repository added. Choose Refresh to read it.");
          })}>Add repository</button><button type="button" disabled={busy} onClick={() => setPreview(null)}>Cancel</button>
        </div>
      </section>}
      <ul>{sources.map((source) => <li key={source.id}>
        <div><strong>{source.repository}</strong><small>{source.accountId} · {source.enabled ? "On" : "Off"}</small><code>{source.binding.root.root}</code></div>
        <button type="button" disabled={busy || !connected} onClick={() => void run(async () => {
          await sdk.myWork.toggle(source.id, source.revision, !source.enabled); setNotice(`${source.repository} is ${source.enabled ? "off" : "on"}.`);
        })}>{source.enabled ? "Turn off" : "Turn on"}</button>
      </li>)}</ul>
    </details>;
  return <section className="my-work-inbox" aria-label="GitHub My Work inbox" data-ready={!query.loading && (data !== undefined || query.error !== null)} data-filters={JSON.stringify(filters)}>
    <header className="my-work-heading"><h2>GitHub</h2>
      {sources.length > 0 && <div className="button-row"><button type="button" disabled={!connected || busy || Boolean(refreshing) || !enabled.length}
        onClick={() => void run(async () => { await sdk.myWork.refresh(); })}>Refresh</button>
        {refreshing && <button type="button" disabled={busy} onClick={() => void run(async () => {
          await sdk.myWork.cancel(refreshing.id); setNotice("Refresh stopped. What was already read is kept.");
        })}>Stop</button>}</div>}
    </header>
    {!connected || query.error || !data ? <LoadStatus query={query} connected={connected} label="GitHub" /> :
      sources.length > 0 && <p className="load-status" role="status">{refreshing ? "Checking GitHub…" : checked ? `Last checked ${at(checked)}` : "Not checked yet. Choose Refresh to read GitHub."}</p>}
    {notice && <p role="status">{notice}</p>}{error && <Alert as="p" role="alert">{error}</Alert>}
    {snapshot.myWorkRefreshes.filter((record) => record.cleanupUnconfirmed && !record.inspection).map((record) => <details className="github-write-review" key={record.id}>
      <summary>An earlier refresh may still be running</summary><p>{record.diagnostic}</p>
      <p className="fine-print">Refresh {record.id}. Moguri couldn't confirm that it stopped. Confirming here only allows a new refresh.</p>
      <button type="button" disabled={busy || !connected} onClick={() => void run(async () => {
        await sdk.myWork.inspect(record.id, record.revision, record.inputDigest, true); setNotice("You can refresh again.");
      })}>Allow a new refresh</button>
    </details>)}
    {!sources.length && repositoryPanel}
    {sources.length > 0 && <>
      <fieldset className="my-work-filters" disabled={busy} aria-label="My Work filters">
        <label>Show<select aria-label="My Work category" value={filters.category ?? ""} onChange={(event) => {
          const category = Object.keys(labels).find((key) => key === event.target.value) as keyof typeof labels | undefined; change({ category });
        }}><option value="">Everything</option>{Object.entries(labels).map(([value, label]) => <option key={value} value={value}>{label} ({data?.counts[value as keyof typeof labels] ?? "?"})</option>)}</select></label>
        <label>Search<input type="search" aria-label="My Work search" value={filters.text ?? ""} onChange={(event) => change({ text: event.target.value })} /></label>
        <button type="button" className="quiet" aria-expanded={moreFilters} aria-controls={moreFilters ? moreId : undefined} onClick={() => setMoreFilters(!moreFilters)}>{extraFilters ? `More filters (${extraFilters})` : "More filters"}</button>
        {(filters.itemId || extraFilters > 0) && <button type="button" className="quiet" onClick={() => { setFilters({}); setSelectedId(null); setOffset(0); }}>Show all work</button>}
        {moreFilters && <div id={moreId} className="my-work-more-filters">
          <label>Repository<select aria-label="My Work repository" value={filters.repository ?? ""} onChange={(event) => change({ repository: event.target.value || undefined })}>
            <option value="">All repositories</option>{repositories.map((repository) => <option value={repository} key={repository}>{repository}</option>)}</select></label>
          <label>Account<select aria-label="My Work account" value={filters.accountId ?? ""} onChange={(event) => change({ accountId: event.target.value || undefined })}>
            <option value="">All accounts</option>{accounts.map(([id, account]) => <option value={id} key={id}>{account} / {id}</option>)}</select></label>
          <label>State<select aria-label="My Work PR state" value={filters.state ?? "open"} onChange={(event) => {
            const state = (["open", "closed", "merged", "all"] as const).find((state) => state === event.target.value); change({ state });
          }}><option value="open">Open</option><option value="closed">Closed</option><option value="merged">Merged</option><option value="all">Any state</option></select></label>
          <label>Last check<select aria-label="My Work freshness" value={filters.freshness ?? ""} onChange={(event) => {
            const freshness = (["fresh", "stale", "partial", "unobserved"] as const).find((value) => value === event.target.value); change({ freshness });
          }}><option value="">Any</option>{Object.entries(freshnessLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        </div>}
      </fieldset>
      {outdated.length > 0 && <section className="my-work-freshness" aria-label="Repository observation status">{outdated.map((state) => <div key={state.source.id} data-freshness={state.freshness}>
        <strong>{state.source.repository}</strong><span>{state.source.accountId} · {freshnessLabels[state.freshness]}{state.observedAt ? ` · ${at(state.observedAt)}` : ""}</span>
        {state.diagnostic && <Alert as="p" tone="warning">{state.diagnostic}</Alert>}
      </div>)}</section>}
      {data && <div className="my-work-list" aria-label="Observed pull requests">
        {data.entries.map((entry) => <article key={entry.id} className="my-work-card" data-item-id={entry.id} data-freshness={entry.freshness}>
          <button type="button" disabled={busy} className="quiet my-work-select" aria-label={`Inspect ${entry.repository}#${entry.number}`} aria-expanded={selectedId === entry.id} onClick={() => choose(entry)}>
            <span><code>{entry.repository}#{entry.number}</code><strong>{entry.pull.item.title}</strong></span><span>{entry.pull.item.state}{entry.pull.item.draft ? " / draft" : ""}</span>
          </button><div className="my-work-reasons">{entry.categories.filter((category) => category !== "open-pr").map((category) => <span key={category} data-reason={category}>{labels[category]}</span>)}</div>
          <div className="my-work-evidence"><span>CI <strong>{entry.pull.ci?.state ?? "not checked"}</strong></span>{entry.freshness !== "fresh" && <span>{freshnessLabels[entry.freshness]} · {at(entry.pull.observedAt)}</span>}{entry.conflicting && <span>Accounts disagree about its state</span>}</div>
        </article>)}
        {!data.entries.length && <p className="dashboard-empty">{data.sources.every((state) => state.freshness === "fresh") ? "No PRs match." : "No PRs match, but not every repository is up to date."}</p>}
      </div>}
      {data && (offset > 0 || data.total > PAGE) && <div className="button-row"><button type="button" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>Previous</button>
        <span>{offset + 1} to {Math.min(offset + PAGE, data.total)} of {data.total}</span><button type="button" disabled={offset + PAGE >= data.total} onClick={() => setOffset(offset + PAGE)}>Next</button></div>}
      {repositoryPanel}
    </>}
    {selected && <section className="my-work-detail" aria-label="My Work item details">
      <h3 ref={heading} tabIndex={-1}>{selected.repository}#{selected.number}: {selected.pull.item.title}</h3>
      <p>{selected.pull.item.state} / head <code>{selected.pull.item.headSha}</code> / review {selected.pull.reviewDecision ?? "no decision yet"}</p>
      <p className="fine-print">PR checked {at(selected.pull.observedAt)}. CI checked {at(selected.pull.ci?.at ?? null)}.</p>
      {selected.pull.diagnostic && <Alert as="p" tone="warning">{selected.pull.diagnostic}</Alert>}
      <details><summary>PR description</summary><pre>{selected.pull.item.body}</pre></details>
      <div className="button-row"><button type="button" onClick={() => void run(() => window.moguri.openExternal(selected.url))}>Open on GitHub</button>
        <button type="button" disabled={busy} onClick={() => void run(async () => { await sdk.myWork.markRead(selected.id); setNotice("Marked as read."); })}>Mark as read</button>
        {related.map(({ id, sourceId }) => <button key={id} type="button" disabled={!connected || busy} onClick={() => void run(async () => {
          const target = await sdk.myWork.navigate(selected.id, sourceId);
          if (!target.navigation.sessionIds.includes(id)) throw new Error("This session is no longer linked to the PR.");
          await openSession(id);
        })}>Open session {snapshot.sessions.find((session) => session.id === id)?.title ?? id}</button>)}
        {reviewProjects.map((project) => <button key={project.id} type="button" disabled={!connected || busy} onClick={() => setReviewing({ projectId: project.id, repository: selected.repository, number: selected.number })}>
          Review without a chat{reviewProjects.length > 1 ? ` in ${project.name}` : ""}</button>)}</div>
      <h4>Review requests</h4>
      {selected.pull.requests === null ? <p>Not checked yet.</p> : selected.pull.requests.length ? <ul>{selected.pull.requests.map((request) =>
        <li key={`${request.kind}:${request.login}`}>{request.kind}: {request.login}{request.kind === "team" || request.kind === "enterprise-team" ? " (you may not be a member)" : ""}</li>)}</ul> : <p>None when last checked.</p>}
      <h4>Review conversations</h4>{selected.pull.threads === null ? <p>Not checked yet.</p> : selected.pull.threads.length ?
        <ul>{selected.pull.threads.map((thread) => <li key={thread.id}><strong>{thread.resolved ? "Resolved" : "Unresolved"}{thread.outdated ? " / outdated" : ""}</strong>
          <span> {thread.path}{thread.line ? `:${thread.line}` : ""}</span><pre>{thread.body}</pre>
          <button type="button" onClick={() => void run(() => window.moguri.openExternal(thread.url))}>Open conversation</button></li>)}</ul> : <p>None when last checked.</p>}
      <h4>CI: {selected.pull.ci?.state ?? "not checked"}</h4>
      {selected.pull.ciWatchId && <p className="fine-print">From CI watch {selected.pull.ciWatchId}.</p>}
      {selected.pull.ci?.state === "no-checks" && <p>This PR has no checks, so CI did not pass or fail.</p>}
      <ul>{selected.pull.ci?.items.map((item) => <li key={`${item.kind}:${item.id}`}><strong>{item.title || `${item.kind} ${item.id}`}</strong> / {item.state} / {item.conclusion ?? "No conclusion"}
        {item.body && <pre>{item.body}</pre>}{item.url && <button type="button" onClick={() => void run(() => window.moguri.openExternal(item.url!))}>Open CI source</button>}</li>)}</ul>
      <details><summary>Where this comes from</summary>{selected.associations.map((association) => <div className="github-binding" key={association.source.id}>
        <strong>{association.source.accountId} / {association.source.binding.projectId}</strong><code>{association.source.binding.root.root}</code>
        <small>Commit {short(association.pull.item.headSha)} · {association.pull.item.state} · {freshnessLabels[association.freshness]} · Refresh {association.refreshId}</small>
        {association.diagnostic && <p>{association.diagnostic}</p>}
        {association.previous && <p>Last complete refresh {association.previous.refreshId}: commit {short(association.previous.pull.item.headSha)} /
          CI {association.previous.pull.ci?.state ?? "not checked"}, {at(association.previous.pull.ci?.at ?? null)}. This is older data.</p>}
        {association.previous && <button type="button" disabled={busy} onClick={() => void run(async () => {
          setOriginal(await sdk.myWork.read(association.previous!.refreshId, { sourceId: association.source.id }));
        })}>Show last complete refresh</button>}
        {association.watch && <p>CI watch {association.watch.operationId}: {association.watch.status} / CI {association.watch.observation?.state ?? "not checked"} /
          {at(association.watch.observation?.at ?? null)}{association.watch.currentHead ? " / same commit" : " / an older commit, not the current CI"}{association.watch.cleanupUnconfirmed ? " / may still be running" : ""}.</p>}
        {association.refreshId && <button type="button" disabled={busy} onClick={() => void run(async () => { setOriginal(await sdk.myWork.read(association.refreshId!, { sourceId: association.source.id })); })}>Show this refresh</button>}
      </div>)}</details>
      {original && <details open><summary>Refresh {original.refresh.id} / {original.refresh.status}</summary><pre>{JSON.stringify(original, null, 2)}</pre></details>}
      <div className="my-work-followup"><label>Work on it from<select aria-label="My Work follow-up source" value={currentSourceId} onChange={(event) => { setSourceId(event.target.value); setFollowup(null); }}>
        <option value="">Choose an account and folder</option>{selected.associations.map((association) => <option key={association.source.id} value={association.source.id}>
          {association.source.accountId} / {snapshot.projects.find((project) => project.id === association.source.binding.projectId)?.name ?? "Removed project"} / {association.source.binding.root.root}</option>)}</select></label>
        <button type="button" disabled={!currentSourceId || busy || !connected} onClick={() => void run(async () => {
          setFollowup({ sourceId: currentSourceId, value: await sdk.myWork.previewFollowup(selected.id, currentSourceId) });
        })}>Start a session…</button>
      </div>
      {followup && <section className="github-write-review" aria-label="Reviewed My Work follow-up"><strong>{followup.value.item.title}</strong>
        <pre>{followup.value.item.body}</pre><p>{followup.value.warning}</p><div className="button-row">
          <button type="button" disabled={busy || !connected} onClick={() => void run(async () => {
            const accepted = followup; setFollowup(null); onDirty?.(false);
            let started;
            try { started = await sdk.myWork.start(accepted.value, accepted.sourceId, true); }
            catch (error) { if (mounted.current) setFollowup(accepted); throw error; }
            if (!started.id) throw new Error("The session wasn't created.");
            if (mounted.current) await openSession(started.id);
          })}>Create session</button><button type="button" disabled={busy} onClick={() => setFollowup(null)}>Cancel</button>
        </div></section>}
    </section>}
    {reviewing && <PullRequestReview key={`${reviewing.projectId}:${reviewing.repository}#${reviewing.number}`} sdk={sdk} snapshot={snapshot} target={reviewing} close={() => setReviewing(null)}
      openSession={openSession} chooseModel={chooseReviewModel} />}
  </section>;
}
