import { useEffect, useState } from "react";
import { envLabel, sessionIndicator, sessionTitle, type BudgetRange, type MoguriSdk, type MyWorkFilters, type RoundupFilters, type Snapshot, type WorkspaceDashboard } from "@moguri-dev/sdk";
import { useMoguri } from "@moguri-dev/sdk/react";
import { UsageDashboard } from "./UsageDashboard.tsx";
import { callEstimate, dollars } from "./BudgetControls.tsx";
import { Alert } from "./Alert.tsx";
import { MyWorkInbox } from "./MyWorkInbox.tsx";
import { DependencyRoundup } from "./DependencyRoundup.tsx";
import { AnalyticsView } from "./AnalyticsView.tsx";
import { AboutNumbers, Breakdown, callCount, Metric, Trend, WarningBadge, count, costRow, duration, knownTokens, tokenRow } from "./DashboardCharts.tsx";
import { Overview, ToolsPage } from "./DashboardInsights.tsx";

// "My work" and "Dependencies" are work queues; the remaining pages are insights that share one range and project filter.
const pages = ["My work", "Dependencies", "Overview", "Usage & cost", "Tools & MCP", "Velocity", "Live"] as const;
type Page = typeof pages[number];
const DAY = 86_400_000, day = (time: number) => new Date(time).toISOString().slice(0, 10);

export function Dashboard({ sdk, snapshot, openSession, initialItemId, initialFilters, initialRoundupFilters, onDirty }: { sdk: MoguriSdk; snapshot: Snapshot; openSession: (id: string) => Promise<void>; initialItemId?: string | null; initialFilters?: MyWorkFilters; initialRoundupFilters?: RoundupFilters; onDirty?: (dirty: boolean) => void }) {
  const { status } = useMoguri(sdk), connected = status === "connected" && snapshot.profileId === sdk.profileId;
  const [page, setPage] = useState<Page>("My work"), [range, setRange] = useState<BudgetRange>({ kind: "days", days: 7 }), [projectId, setProjectId] = useState("");
  const [custom, setCustom] = useState(() => ({ from: day(Date.now() - 364 * DAY), to: day(Date.now()) }));
  const [state, setState] = useState<{ sdk: MoguriSdk; key: string; value?: WorkspaceDashboard; error?: string } | null>(null), [navigationError, setNavigationError] = useState("");
  const [opening, setOpening] = useState<string | null>(null);
  const [roundupItem, setRoundupItem] = useState<string | null>(null);
  useEffect(() => {
    // A newer inbox navigation replaces an earlier "Open in My Work" choice from the roundup.
    if (initialItemId || initialFilters !== undefined) { setRoundupItem(null); setPage("My work"); setProjectId(initialFilters?.projectId ?? ""); }
  }, [initialItemId, initialFilters]);
  useEffect(() => { if (initialRoundupFilters) setPage("Dependencies"); }, [initialRoundupFilters]);
  const stamp = JSON.stringify([snapshot.sessions.map((session) => [session.id, session.revision, session.status, session.turnId, session.updatedAt]), snapshot.budgetEntries, snapshot.budgetPlans, snapshot.projects, snapshot.budgetPolicy.revision, snapshot.operationEntries.map((entry) => `${entry.id}:${entry.revision}`)]);
  const key = JSON.stringify([range, projectId, stamp, connected]), current = state?.sdk === sdk && state.key === key, data = current ? state.value : undefined;
  useEffect(() => {
    let active = true; setState({ sdk, key });
    if (!connected) { setState({ sdk, key, error: "Dashboard history is unavailable while this profile's service is not connected. No empty totals were substituted." }); return; }
    void sdk.dashboard.overview({ range, ...(projectId ? { projectId } : {}) }).then((result) => { if (active) setState({ sdk, key, value: result.dashboard }); })
      .catch((error: unknown) => { if (active) setState({ sdk, key, error: error instanceof Error ? error.message : "Dashboard data is unavailable. No empty totals were substituted." }); });
    return () => { active = false; };
  }, [sdk, key]);
  const navigate = (id: string) => {
    setNavigationError(""); setOpening(id);
    void (async () => {
      const current = sdk.getState();
      if (current.status !== "connected" || current.snapshot?.profileId !== snapshot.profileId || !current.snapshot.sessions.some((session) => session.id === id)) {
        throw new Error("The exact session is unavailable in this connected profile. No replacement was opened.");
      }
      await openSession(id);
      requestAnimationFrame(() => document.querySelector<HTMLElement>(`.session-header[data-session-id="${CSS.escape(id)}"] h1`)?.focus());
    })().catch((error: unknown) => setNavigationError(error instanceof Error ? error.message : "The selected session could not be opened. Your draft is preserved."))
      .finally(() => setOpening(null));
  };
  const presets = [7, 30, 60, 90] as const;
  const selectRange = (value: string) => {
    if (value === "custom") setRange({ kind: "custom", ...custom });
    else { const days = presets.find((days) => String(days) === value); if (days) setRange({ kind: "days", days }); }
  };
  const unfiltered = page === "Live" || page === "Dependencies", insights = page === "Overview" || page === "Usage & cost" || page === "Velocity";
  return <section className="workspace-dashboard" aria-label="Profile dashboard">
    <nav className="dashboard-pages" aria-label="Dashboard pages">{pages.map((name) => <button key={name} type="button" data-group={name === "Overview" ? "insights" : undefined} aria-current={page === name ? "page" : undefined} onClick={() => setPage(name)}>{name}</button>)}</nav>
    {!unfiltered && <><div className="dashboard-filters"><label>Range<select aria-label="Dashboard date range" value={range.kind === "days" ? String(range.days) : "custom"} onChange={(event) => selectRange(event.target.value)}>
      {presets.map((days) => <option key={days} value={String(days)}>Last {days} days</option>)}<option value="custom">Custom range</option></select></label>
      <label>Project<select aria-label="Dashboard project" value={projectId} onChange={(event) => setProjectId(event.target.value)}><option value="">All projects</option>{snapshot.projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}{projectId && !snapshot.projects.some((project) => project.id === projectId) && <option value={projectId}>Removed project</option>}</select></label>
      <span className="dashboard-filter-note">UTC dates</span>
    </div>
    {range.kind === "custom" && <div className="dashboard-custom"><label>From<input type="date" aria-label="Dashboard range from" value={custom.from} onChange={(event) => setCustom((value) => ({ ...value, from: event.target.value }))} /></label><label>Through<input type="date" aria-label="Dashboard range through" value={custom.to} onChange={(event) => setCustom((value) => ({ ...value, to: event.target.value }))} /></label>
      <button type="button" disabled={!custom.from || !custom.to || custom.from > custom.to} onClick={() => setRange({ kind: "custom", ...custom })}>Apply range</button>{custom.from > custom.to && <Alert as="span" role="alert">From must be on or before Through.</Alert>}</div>}</>}
    {page === "My work" && <><MyWorkInbox sdk={sdk} snapshot={snapshot} connected={connected} openSession={openSession} projectId={projectId} initialItemId={roundupItem ?? initialItemId} initialFilters={initialFilters} onDirty={onDirty} />
      <ActiveSessions sdk={sdk} snapshot={snapshot} projectId={projectId} connected={connected} disabled={opening !== null} navigate={navigate} /></>}
    {page === "Live" && <AnalyticsView sdk={sdk} connected={connected} openSession={navigate} />}
    {page === "Dependencies" && <DependencyRoundup sdk={sdk} snapshot={snapshot} connected={connected} initialFilters={initialRoundupFilters}
      openItem={(itemId) => { setProjectId(""); setRoundupItem(itemId); setPage("My work"); }} />}
    {page === "Tools & MCP" && (connected ? <section aria-label="Tools & MCP dashboard"><header className="dashboard-page-heading"><h2>Tools &amp; MCP</h2></header>
      <ToolsPage sdk={sdk} range={range} projectId={projectId} stamp={stamp} /></section> :
      <Alert as="p" className="inline-error" role="alert">Tool outcomes are unavailable while this profile's service is not connected. No empty totals were substituted.</Alert>)}
    {(insights || page === "My work") && current && state.error && <Alert as="p" className="inline-error" role="alert">{state.error}</Alert>}{navigationError && <Alert as="p" className="inline-error" role="alert">{navigationError}</Alert>}
    {(insights || page === "My work") && !data && !(current && state.error) && <p role="status">Reading authoritative dashboard data...</p>}
    {(insights || page === "My work") && data && <section aria-label={`${page} dashboard`}>
      <header className="dashboard-page-heading"><h2>{page}</h2><span>{data.window.from} to {data.window.to}</span></header>
      {page === "My work" ? <MyWorkSummary snapshot={snapshot} data={data} connected={connected} disabled={opening !== null} navigate={navigate} />
      : page === "Overview" ? <Overview sdk={sdk} snapshot={snapshot} data={data} projectId={projectId} stamp={stamp} navigate={navigate} openPage={setPage} />
      : page === "Usage & cost" ? <UsageAndCost data={data} />
      : <Velocity data={data} />}
    </section>}
    {page === "Usage & cost" && <details className="dashboard-details"><summary>Detailed accounting and original records</summary><UsageDashboard key={JSON.stringify([sdk.profileId, range, projectId])} sdk={sdk} snapshot={snapshot} initialFilters={{ range, ...(projectId ? { projectId } : {}) }} /></details>}
  </section>;
}

function MyWorkSummary({ snapshot, data, connected, disabled, navigate }: { snapshot: Snapshot; data: WorkspaceDashboard; connected: boolean; disabled: boolean; navigate: (id: string) => void }) {
  return <>
    <div className="dashboard-metrics"><Metric label="Open" value={count(data.work.open)} /><Metric label="In progress" value={count(data.work.inProgress)} /><Metric label="Completed" value={count(data.work.completed)} /><Metric label="Projects" value={count(data.projects.length)} /></div>
    <Trend title="Completed turns" values={data.days.map((value) => ({ date: value.date, value: value.completedTurns }))} />
    <div className="dashboard-projects">{data.projects.map((project) => <article className="dashboard-project" key={project.projectId ?? "chats"}><header><h3>{project.name}</h3><small>{knownTokens(project.totals)} tokens</small></header>
      <div className="work-ribbon" aria-hidden="true">{(["open", "inProgress", "completed", "archived"] as const).map((status) => <span key={status} className={status} style={{ flexGrow: project.work[status] }} />)}</div>
      <p className="work-counts">{project.work.open} open / {project.work.inProgress} in progress / {project.work.completed} completed{project.work.archived ? ` / ${project.work.archived} archived` : ""}</p>
      <ul>{project.sessionIds.map((id) => { const session = snapshot.sessions.find((value) => value.id === id); return session ? <li key={id}><button type="button" className="quiet" disabled={!connected || disabled} onClick={() => navigate(id)}>{session.title}</button><span>{sessionIndicator(session, snapshot).label}</span></li> : null; })}</ul>
      {!project.sessionIds.length && <p className="dashboard-empty">No current or recently completed sessions in this range.</p>}
    </article>)}</div>{!data.projects.length && <div className="dashboard-empty-state"><h3>No projects or chats yet</h3><p>Choose New to start a session.</p></div>}
  </>;
}

function UsageAndCost({ data }: { data: WorkspaceDashboard }) {
  const totals = data.totals;
  return <>
    <div className="dashboard-metrics dashboard-kpis">
      <Metric label="Estimated spend" value={totals.calls ? dollars(totals.knownEstimatedUsd) : "No model calls"} detail={totals.unpricedCalls ? "Known estimates only" : "Captured estimates, not invoices"} />
      <Metric label="Reported tokens" value={knownTokens(totals)} />
      <Metric label="Model calls" value={count(totals.calls)} />
      <Metric label="Input tokens" value={totals.inputTokens === null ? "Not fully reported" : count(totals.inputTokens)} />
      <Metric label="Output tokens" value={totals.outputTokens === null ? "Not fully reported" : count(totals.outputTokens)} />
      <Metric label="Held estimate" value={totals.heldUsd === null ? "Unknown" : dollars(totals.heldUsd)} detail="Billed spend: not reported" />
    </div>
    <div className="dashboard-badges">
      {data.window.excludedUncertainTimeCalls > 0 && <WarningBadge>{callCount(data.window.excludedUncertainTimeCalls)} without a verified date excluded</WarningBadge>}
      {totals.unpricedCalls > 0 && <WarningBadge>{callCount(totals.unpricedCalls)} unpriced</WarningBadge>}
      {totals.unknownTokenCalls > 0 && <WarningBadge>{callCount(totals.unknownTokenCalls)} without token reports</WarningBadge>}
      <AboutNumbers>{callEstimate(totals)}. Estimates, undispatched holds, provider reports and bills are distinct; billed spend is not reported by providers. Missing prices are not free usage and gaps in token reports are not zero usage. Cached input is not counted twice. Only this profile's records are shown; charts never change budget charges and deleted history is not reconstructed.</AboutNumbers>
    </div>
    <div className="dashboard-breakdowns">
      <Trend title="Estimated cost (USD)" money values={data.days.map((value) => ({ date: value.date, value: value.totals.estimatedUsd }))} />
      <Trend title="Reported tokens" values={data.days.map((value) => ({ date: value.date, value: value.totals.reportedTokens }))} />
      <Breakdown title="Estimated USD by project" format={dollars} empty="No recorded model calls or holds in this range." rows={data.projects.map((value) => costRow(value.projectId ?? "chats", value.name, value.totals))} />
      <Breakdown title="Estimated USD by model" format={dollars} empty="No recorded model calls or holds in this range." rows={data.models.map((value) => costRow(value.modelId, value.name, value.totals))} />
      <Breakdown title="Tokens by project" format={count} empty="No recorded model calls or holds in this range." rows={data.projects.map((value) => tokenRow(value.projectId ?? "chats", value.name, value.totals))} />
      <Breakdown title="Tokens by model" format={count} empty="No recorded model calls or holds in this range." rows={data.models.map((value) => tokenRow(value.modelId, value.name, value.totals))} />
    </div>
  </>;
}

function Velocity({ data }: { data: WorkspaceDashboard }) {
  const velocity = data.velocity;
  return <>
    <div className="dashboard-metrics"><Metric label="Completed turns" value={count(velocity.completedTurns)} /><Metric label="Median completion" value={duration(velocity.medianCompletionMs)} /><Metric label="User interventions" value={count(velocity.interventions)} /><Metric label="Completion change" value={velocity.completionChangePercent === null ? "No baseline" : `${velocity.completionChangePercent >= 0 ? "+" : ""}${velocity.completionChangePercent.toFixed(1)}%`} detail={`${velocity.previousCompletedTurns} in the previous equal range`} /></div>
    <div className="dashboard-badges">
      {velocity.failedTurns > 0 && <WarningBadge>{velocity.failedTurns} failed turns</WarningBadge>}
      {velocity.interruptedTurns > 0 && <WarningBadge>{velocity.interruptedTurns} stopped or partial turns</WarningBadge>}
      {velocity.unmeasuredCompletions > 0 && <WarningBadge>{velocity.unmeasuredCompletions} completions without valid timing</WarningBadge>}
      <span className="dashboard-filter-note">Not a measured productivity increase.</span>
      <AboutNumbers>Only retained agent turns are observed. Interventions count actual user approvals and answers, not inferred rework or wasted time. Completion change compares the previous equal range.</AboutNumbers>
    </div>
    <Trend title="Completed turns" values={data.days.map((value) => ({ date: value.date, value: value.completedTurns }))} />
    <div className="dashboard-breakdowns"><Trend title="User interventions" values={data.days.map((value) => ({ date: value.date, value: value.interventions }))} /><Trend title="Median completion (seconds)" values={data.days.map((value) => ({ date: value.date, value: value.medianCompletionMs === null ? null : value.medianCompletionMs / 1000 }))} /></div>
  </>;
}

function ActiveSessions({ sdk, snapshot, projectId, connected, disabled, navigate }: {
  sdk: MoguriSdk; snapshot: Snapshot; projectId: string; connected: boolean; disabled: boolean; navigate: (id: string) => void;
}) {
  const entries = (snapshot.profileId === sdk.profileId ? snapshot.sessions : []).filter((session) =>
    (!projectId || session.projectId === projectId) && session.status !== "archived" &&
    (session.turnId !== null || session.pendingApproval || session.pendingQuestionId || ["running", "waiting_input", "stopping"].includes(session.status)))
    .map((session) => {
      const waiting = Boolean(session.pendingApproval || session.pendingQuestionId || session.status === "waiting_input");
      const confirmed = waiting || session.turnId !== null && ["running", "stopping"].includes(session.status);
      return { session, waiting, label: confirmed ? sessionIndicator(session, snapshot).label : "Activity unconfirmed" };
    }).sort((a, b) => Number(b.waiting) - Number(a.waiting) || b.session.updatedAt.localeCompare(a.session.updatedAt) || a.session.id.localeCompare(b.session.id));
  const attention = entries.filter((entry) => entry.waiting).length;
  return <section className="dashboard-active" aria-label="Active sessions">
    <header><h2>Active sessions</h2><span role="status" aria-atomic="true">{connected ?
      `${entries.length} active${entries.some((entry) => entry.label === "Activity unconfirmed") ? " or unconfirmed" : ""} / ${attention} need attention` : "Last observed activity; service is not connected."}</span></header>
    <p className="fine-print">Current activity in {snapshot.profile?.name ?? sdk.profileId}, independent of the date range. Held prompts are not active work.</p>
    {entries.length ? <ul>{entries.map(({ session, waiting, label }) => {
      const owner = session.projectId ? snapshot.projects.find((project) => project.id === session.projectId)?.name ?? "Unavailable project" :
        session.projectFolderId ? snapshot.projectFolders.find((folder) => folder.id === session.projectFolderId)?.name ?? "Unavailable project group" : "Project-free chat";
      return <li key={session.id}><button type="button" data-session-id={session.id} data-needs-attention={waiting || undefined}
        disabled={!connected || disabled} aria-label={`Open session ${sessionTitle(session)}`} onClick={() => navigate(session.id)}>
        <span className="dashboard-active-title">{sessionTitle(session)}<small>{owner} / {envLabel(session.controls.env)}</small></span>
        <span className="dashboard-active-state">{connected ? label : `Last observed: ${label}`}</span>
      </button></li>;
    })}</ul> : connected ? <p>No active sessions{projectId ? " in this project" : " in this profile"}.</p> : <p>Current activity is unavailable. Last observed records cannot confirm that no work is running.</p>}
  </section>;
}
