import { useEffect, useState } from "react";
import { type BudgetRange, type MoguriSdk, type MyWorkFilters, type RoundupFilters, type Snapshot } from "@moguri-dev/sdk";
import { useLiveQuery, useMoguri } from "@moguri-dev/sdk/react";
import { UsageDashboard } from "./UsageDashboard.tsx";
import { callEstimate, dollars } from "./BudgetControls.tsx";
import { Alert } from "./Alert.tsx";
import { MyWorkInbox } from "./MyWorkInbox.tsx";
import { DependencyRoundup } from "./DependencyRoundup.tsx";
import { AnalyticsView } from "./AnalyticsView.tsx";
import { AboutNumbers, Breakdown, callCount, Metric, Trend, WarningBadge, count, costRow, duration, knownTokens, tokenRow } from "./DashboardCharts.tsx";
import { Overview, ToolsPage, type WorkspaceDashboard } from "./DashboardInsights.tsx";
import { LoadStatus } from "./DashboardLoad.tsx";
import { ProjectWork, SessionWork, WorkSummary } from "./DashboardWork.tsx";

// "My work" and "Dependencies" are work queues; the remaining pages are insights that share one range and project filter.
const pages = ["My work", "Dependencies", "Overview", "Usage & cost", "Tools & MCP", "Velocity", "Live"] as const;
type Page = typeof pages[number];
const DAY = 86_400_000, day = (time: number) => new Date(time).toISOString().slice(0, 10);

export function Dashboard({ sdk, snapshot, openSession, initialItemId, initialFilters, initialRoundupFilters, chooseReviewModel, onDirty }: { sdk: MoguriSdk; snapshot: Snapshot; openSession: (id: string) => Promise<void>; initialItemId?: string | null; initialFilters?: MyWorkFilters; initialRoundupFilters?: RoundupFilters; chooseReviewModel?: () => void; onDirty?: (dirty: boolean) => void }) {
  const { status } = useMoguri(sdk), connected = status === "connected" && snapshot.profileId === sdk.profileId;
  const [page, setPage] = useState<Page>("My work"), [range, setRange] = useState<BudgetRange>({ kind: "days", days: 7 }), [projectId, setProjectId] = useState("");
  const [custom, setCustom] = useState(() => ({ from: day(Date.now() - 364 * DAY), to: day(Date.now()) }));
  const [navigationError, setNavigationError] = useState("");
  const [opening, setOpening] = useState<string | null>(null);
  const [roundupItem, setRoundupItem] = useState<string | null>(null);
  useEffect(() => {
    // A newer inbox navigation replaces an earlier "Open in My Work" choice from the roundup.
    if (initialItemId || initialFilters !== undefined) { setRoundupItem(null); setPage("My work"); setProjectId(initialFilters?.projectId ?? ""); }
  }, [initialItemId, initialFilters]);
  useEffect(() => { if (initialRoundupFilters) setPage("Dependencies"); }, [initialRoundupFilters]);
  const unfiltered = page === "Live" || page === "Dependencies", summarized = !unfiltered && page !== "Tools & MCP";
  const changed = String(snapshot.seq), overview = useLiveQuery(sdk, JSON.stringify([sdk.profileId, range, projectId]),
    (signal) => sdk.dashboard.overview({ range, ...(projectId ? { projectId } : {}) }, signal).then((result) => result.dashboard), { changed, enabled: connected && summarized });
  const data = overview.value;
  const navigate = (id: string) => {
    setNavigationError(""); setOpening(id);
    void (async () => {
      const current = sdk.getState();
      if (current.status !== "connected" || current.snapshot?.profileId !== snapshot.profileId || !current.snapshot.sessions.some((session) => session.id === id)) {
        throw new Error("This session isn't available right now.");
      }
      await openSession(id);
      requestAnimationFrame(() => document.querySelector<HTMLElement>(`.session-header[data-session-id="${CSS.escape(id)}"] h1`)?.focus());
    })().catch((error: unknown) => setNavigationError(error instanceof Error ? error.message : "The selected session could not be opened. Your draft is preserved."))
      .finally(() => setOpening(null));
  };
  const navigation = { connected, disabled: opening !== null, navigate };
  const presets = [7, 30, 60, 90] as const;
  const selectRange = (value: string) => {
    if (value === "custom") setRange({ kind: "custom", ...custom });
    else { const days = presets.find((days) => String(days) === value); if (days) setRange({ kind: "days", days }); }
  };
  return <section className="workspace-dashboard" aria-label="Profile dashboard">
    <nav className="dashboard-pages" aria-label="Dashboard pages">{pages.map((name) => <button key={name} type="button" data-group={name === "Overview" ? "insights" : undefined} aria-current={page === name ? "page" : undefined} onClick={() => setPage(name)}>{name}</button>)}</nav>
    {!unfiltered && <><div className="dashboard-filters"><select aria-label="Dashboard date range" title="Dates are in UTC" value={range.kind === "days" ? String(range.days) : "custom"} onChange={(event) => selectRange(event.target.value)}>
      {presets.map((days) => <option key={days} value={String(days)}>Last {days} days</option>)}<option value="custom">Custom range</option></select>
      {(snapshot.projects.length > 0 || projectId) && <select aria-label="Dashboard project" value={projectId} onChange={(event) => setProjectId(event.target.value)}><option value="">All projects</option>{snapshot.projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}{projectId && !snapshot.projects.some((project) => project.id === projectId) && <option value={projectId}>Removed project</option>}</select>}
    </div>
    {range.kind === "custom" && <div className="dashboard-custom"><label>From<input type="date" aria-label="Dashboard range from" value={custom.from} onChange={(event) => setCustom((value) => ({ ...value, from: event.target.value }))} /></label><label>Through<input type="date" aria-label="Dashboard range through" value={custom.to} onChange={(event) => setCustom((value) => ({ ...value, to: event.target.value }))} /></label>
      <button type="button" disabled={!custom.from || !custom.to || custom.from > custom.to} onClick={() => setRange({ kind: "custom", ...custom })}>Apply range</button>{custom.from > custom.to && <Alert as="span" role="alert">From must be on or before Through.</Alert>}</div>}</>}
    {navigationError && <Alert as="p" className="inline-error" role="alert">{navigationError}</Alert>}
    {page === "My work" && <>
      <SessionWork snapshot={snapshot} projectId={projectId} {...navigation} />
      <section className="dashboard-section" aria-label="My work dashboard" aria-busy={overview.loading}>
        <header className="dashboard-page-heading"><h2>Usage</h2><LoadStatus query={overview} connected={connected} label="Usage" /></header>
        {data && <WorkSummary data={data} openUsage={() => setPage("Usage & cost")} />}
      </section>
      <MyWorkInbox sdk={sdk} snapshot={snapshot} connected={connected} openSession={openSession} projectId={projectId} initialItemId={roundupItem ?? initialItemId} initialFilters={initialFilters} chooseReviewModel={chooseReviewModel} onDirty={onDirty} />
      {data && <ProjectWork snapshot={snapshot} data={data} {...navigation} />}
    </>}
    {page === "Live" && <AnalyticsView sdk={sdk} connected={connected} openSession={navigate} />}
    {page === "Dependencies" && <DependencyRoundup sdk={sdk} snapshot={snapshot} connected={connected} initialFilters={initialRoundupFilters}
      openItem={(itemId) => { setProjectId(""); setRoundupItem(itemId); setPage("My work"); }} />}
    {page === "Tools & MCP" && <ToolsPage sdk={sdk} range={range} projectId={projectId} changed={changed} connected={connected} />}
    {summarized && page !== "My work" && <section aria-label={`${page} dashboard`} aria-busy={overview.loading}>
      <header className="dashboard-page-heading"><h2>{page}</h2><LoadStatus query={overview} connected={connected} label={page} /></header>
      {data && (page === "Overview" ? <Overview sdk={sdk} data={data} projectId={projectId} changed={changed} connected={connected} navigate={navigate} openPage={setPage} />
      : page === "Usage & cost" ? <UsageAndCost data={data} />
      : <Velocity data={data} />)}
    </section>}
    {page === "Usage & cost" && <details className="dashboard-details"><summary>All calls and filters</summary><UsageDashboard key={JSON.stringify([sdk.profileId, range, projectId])} sdk={sdk} snapshot={snapshot} connected={connected} initialFilters={{ range, ...(projectId ? { projectId } : {}) }} /></details>}
  </section>;
}

function UsageAndCost({ data }: { data: WorkspaceDashboard }) {
  const totals = data.totals;
  return <>
    <div className="dashboard-metrics dashboard-kpis">
      <Metric label="Estimated spend" value={totals.calls ? dollars(totals.knownEstimatedUsd) : "No model calls"} detail={totals.unpricedCalls ? "Some calls have no price" : "An estimate, not a bill"} />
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
      <AboutNumbers>{callEstimate(totals)}. Estimated, held, reported and billed amounts are separate. Providers don't report what they bill. A missing price doesn't mean a call was free, and a missing token report doesn't mean zero tokens. Only this profile is counted, without deleted history.</AboutNumbers>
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
      <AboutNumbers>Counts agent turns in this profile's history. Interventions are your approvals and answers. Completion change compares with the same number of days before.</AboutNumbers>
    </div>
    <Trend title="Completed turns" values={data.days.map((value) => ({ date: value.date, value: value.completedTurns }))} />
    <div className="dashboard-breakdowns"><Trend title="User interventions" values={data.days.map((value) => ({ date: value.date, value: value.interventions }))} /><Trend title="Median completion (seconds)" values={data.days.map((value) => ({ date: value.date, value: value.medianCompletionMs === null ? null : value.medianCompletionMs / 1000 }))} /></div>
  </>;
}
