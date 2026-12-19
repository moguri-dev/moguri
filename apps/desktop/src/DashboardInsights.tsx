import { useLiveQuery } from "@moguri-dev/sdk/react";
import type { BudgetRange, BudgetWindow, DashboardResponse, MoguriSdk, TelemetryResponse } from "@moguri-dev/sdk";

/** The dashboard projection, including the service-computed insights (protocol 129). */
export type WorkspaceDashboard = DashboardResponse["dashboard"];
import { dollars } from "./BudgetControls.tsx";
import { LoadStatus } from "./DashboardLoad.tsx";
import { AboutNumbers, Breakdown, callCount, Metric, Trend, WarningBadge, count, costRow, duration, percent, pointDelta, relativeDelta, type BreakdownRow } from "./DashboardCharts.tsx";

type Operations = Extract<TelemetryResponse, { type: "telemetry.operations" }>;
const DAY = 86_400_000, utc = (date: string) => Date.parse(`${date}T00:00:00Z`), iso = (time: number) => new Date(time).toISOString().slice(0, 10);

/** The equal-length UTC range immediately before a dated window, or null when the window has no fixed start. */
export function previousRange(window: Pick<BudgetWindow, "from" | "to">): Extract<BudgetRange, { kind: "custom" }> | null {
  if (!window.from || !window.to) return null;
  const from = utc(window.from), to = utc(window.to);
  if (!Number.isFinite(from) || !Number.isFinite(to) || to < from) return null;
  const days = Math.round((to - from) / DAY) + 1;
  return { kind: "custom", from: iso(from - days * DAY), to: iso(from - DAY) };
}

/** Cached input / known input. Unknown when no input is reported or no call reported cache detail. */
export const cacheRatio = (totals: WorkspaceDashboard["totals"]) => totals.knownInputTokens > 0 && totals.unknownCacheReadCalls < totals.calls ? totals.knownCacheReadTokens / totals.knownInputTokens : null;

const operationName = (group: Operations["groups"][number]) => `${group.family === "mcp" ? `MCP ${group.serverId ?? "unknown server"}` : "Tool"}: ${group.name ?? "unnamed"}${group.actor === "model" ? "" : ` (${group.actor})`}`;
const failingRows = (operations: Operations): BreakdownRow[] => operations.groups.filter((group) => group.totals.failed > 0).map((group) => ({
  id: JSON.stringify([group.family, group.serverId, group.name, group.actor]), name: operationName(group), value: group.totals.failed,
  note: group.totals.failureRate === null ? undefined : `${percent(group.totals.failureRate)} of ${group.totals.knownResults} finished calls`,
}));

export function Overview({ sdk, data, projectId, changed, connected, navigate, openPage }: {
  sdk: MoguriSdk; data: WorkspaceDashboard; projectId: string; changed: string; connected: boolean; navigate: (id: string) => void; openPage: (page: "Usage & cost" | "Tools & MCP") => void;
}) {
  const previous = previousRange(data.window), current: BudgetRange | null = data.window.from && data.window.to ? { kind: "custom", from: data.window.from, to: data.window.to } : null;
  const scope = projectId ? { projectId } : {};
  const range = (name: string, value: BudgetRange | null) => [JSON.stringify([sdk.profileId, name, value, projectId]), { changed, enabled: connected && value !== null }] as const;
  const [beforeKey, beforeOptions] = range("before", previous), [toolsKey, toolsOptions] = range("tools", current), [priorToolsKey, priorToolsOptions] = range("tools before", previous);
  const before = useLiveQuery(sdk, beforeKey, (signal) => sdk.dashboard.overview({ range: previous!, ...scope }, signal).then((result) => result.dashboard), beforeOptions);
  const operations = useLiveQuery(sdk, toolsKey, (signal) => sdk.telemetry.operations({ range: current!, ...scope, limit: 1 }, signal), toolsOptions);
  const priorOperations = useLiveQuery(sdk, priorToolsKey, (signal) => sdk.telemetry.operations({ range: previous!, ...scope, limit: 1 }, signal), priorToolsOptions);
  const prior = before.value, ops = operations.value, baseline = previous ? `${previous.from} to ${previous.to}` : undefined;
  const { outcomes, sessions, workspaces, languages, skills } = data.insights, linked = outcomes.sessions - outcomes.withoutPullRequest;
  const ratio = cacheRatio(data.totals), priorRatio = prior ? cacheRatio(prior.totals) : null;
  const failure = ops?.totals.failureRate ?? null;
  const idle = data.totals.calls === 0 && !data.totals.plannedHolds && !(ops?.totals.attempts);
  const toolStatus = (operations.error || !ops || !connected) && <LoadStatus query={operations} connected={connected} label="Tools" named={idle} />;
  return <>
    <div className="dashboard-metrics dashboard-kpis">
      <Metric label="Estimated cost" value={data.totals.calls ? dollars(data.totals.knownEstimatedUsd) : "No model calls"} detail={data.totals.unpricedCalls ? "Some calls have no price" : undefined}
        delta={prior ? relativeDelta(data.totals.knownEstimatedUsd, prior.totals.calls ? prior.totals.knownEstimatedUsd : null) : null} baseline={baseline} />
      <Metric label="Reported tokens" value={count(data.totals.knownReportedTokens)} detail={data.totals.unknownTokenCalls ? `${callCount(data.totals.unknownTokenCalls)} unreported` : undefined}
        delta={prior ? relativeDelta(data.totals.knownReportedTokens, prior.totals.calls ? prior.totals.knownReportedTokens : null) : null} baseline={baseline} />
      <Metric label="Sessions" value={count(outcomes.sessions)} detail={`${count(data.work.inProgress)} in progress`} />
      <Metric label="Tool failure rate" value={!ops ? operations.error ? "Unavailable" : "Loading…" : failure === null ? "No results" : percent(failure)}
        detail={ops ? `${count(ops.totals.failed)} of ${count(ops.totals.knownResults)} finished calls` : undefined}
        delta={ops && priorOperations.value ? pointDelta(failure, priorOperations.value.totals.failureRate) : null} baseline={baseline} />
      <Metric label="Cache hit ratio" value={ratio === null ? "Not reported" : percent(ratio)} detail={data.totals.unknownCacheReadCalls ? `${callCount(data.totals.unknownCacheReadCalls)} without cache detail` : "Cached input / known input"}
        delta={prior ? pointDelta(ratio, priorRatio) : null} baseline={baseline} />
      <Metric label="Merged work" value={linked ? `${outcomes.merged} of ${linked}` : "No linked PRs"}
        detail={linked ? `Sessions with a linked PR; ${outcomes.open + outcomes.draft} open, ${outcomes.closed} closed${outcomes.unknown ? `, ${outcomes.unknown} not observed` : ""}` : "Link a PR to a session to track outcomes"} />
    </div>
    <div className="dashboard-badges">
      {data.window.excludedUncertainTimeCalls > 0 && <WarningBadge>{callCount(data.window.excludedUncertainTimeCalls)} without a verified date excluded</WarningBadge>}
      {data.totals.unpricedCalls > 0 && <WarningBadge>{callCount(data.totals.unpricedCalls)} unpriced</WarningBadge>}
      {data.totals.unknownTokenCalls > 0 && <WarningBadge>{callCount(data.totals.unknownTokenCalls)} without token reports</WarningBadge>}
      {previous && (before.error || !connected) && <LoadStatus query={before} connected={connected} label="Previous range" named />}
      {previous && (priorOperations.error || !connected) && <LoadStatus query={priorOperations} connected={connected} label="Previous tool results" named />}
      <AboutNumbers>Costs are estimates from the price at the time of each call, not bills. Changes compare with the same number of days before ({baseline ?? "none"}, UTC). Calls without a token, price or cache report are left out, not counted as zero. Merged work counts sessions with a linked PR, as last seen on GitHub.</AboutNumbers>
    </div>
    {idle ? ops ? <>{toolStatus}<div className="dashboard-empty-state"><h3>No activity in this range yet</h3><p>Start a session with New, or widen the range. Cost, tokens and tool outcomes appear here as soon as a model call is recorded.</p></div></> : toolStatus : <>
      <Trend title="Estimated cost (USD)" money values={data.days.map((value) => ({ date: value.date, value: value.totals.estimatedUsd }))} />
      <div className="dashboard-breakdowns">
        <Breakdown title="Most expensive sessions" limit={5} format={dollars} empty="No priced session calls in this range."
          rows={sessions.map((value) => {
            const row = costRow(value.sessionId, value.deleted ? "Deleted session" : value.title, value.totals);
            return value.deleted ? row : { ...row, action: () => navigate(value.sessionId), actionLabel: `Open session ${row.name}` };
          })} />
        <Breakdown title="Most expensive workspaces" limit={5} format={dollars} empty="No priced calls in this range." rows={workspaces.map((value) => costRow(value.key, value.name, value.totals))} />
        <Breakdown title="Most expensive models" limit={5} format={dollars} empty="No priced calls in this range." rows={data.models.map((value) => costRow(value.modelId, value.name, value.totals))} />
        <div>{toolStatus}
          {ops && <Breakdown title="Most failing tools and MCP servers" limit={5} format={count} empty="No failed tool or MCP calls in this range." rows={failingRows(ops)} />}</div>
        <Breakdown title="Languages edited" limit={5} format={count} empty="No file edits in this range."
          rows={languages.map((value) => ({ id: value.language, name: value.language, value: value.edits, note: `${value.extensions.join(", ")}${value.failed ? ` · ${value.failed} failed` : ""}` }))} />
        <Breakdown title="Skills used" limit={5} format={count} empty="No skills loaded in this range."
          rows={skills.map((value) => ({ id: value.name, name: value.name, value: value.loads, note: `${value.sessions} sessions · ${value.modelLoads} by the agent` }))} />
        <Breakdown title="Slowest first output" limit={5} format={(value) => duration(value)} empty="No measured first-output delays in this range."
          rows={data.models.flatMap((value) => value.totals.meanFirstOutputMs === null ? [] : [{ id: value.modelId, name: value.name, value: value.totals.meanFirstOutputMs, note: `${value.totals.firstOutputSamples} measured calls` }])} />
      </div>
      <div className="button-row"><button type="button" onClick={() => openPage("Usage & cost")}>Open usage and cost</button><button type="button" onClick={() => openPage("Tools & MCP")}>Open tools and MCP</button></div>
    </>}
  </>;
}

export function ToolsPage({ sdk, range, projectId, changed, connected }: { sdk: MoguriSdk; range: BudgetRange; projectId: string; changed: string; connected: boolean }) {
  const operations = useLiveQuery(sdk, JSON.stringify([sdk.profileId, range, projectId]), (signal) => sdk.telemetry.operations({ range, ...(projectId ? { projectId } : {}), limit: 1 }, signal), { changed, enabled: connected });
  return <section aria-label="Tools & MCP dashboard" aria-busy={operations.loading}>
    <header className="dashboard-page-heading"><h2>Tools &amp; MCP</h2><LoadStatus query={operations} connected={connected} label="Tools & MCP" /></header>
    {operations.value && <ToolOutcomes value={operations.value} />}
  </section>;
}

function ToolOutcomes({ value }: { value: Operations }) {
  const totals = value.totals;
  const groups = [...value.groups].sort((left, right) => right.totals.failed - left.totals.failed || right.totals.attempts - left.totals.attempts || operationName(left).localeCompare(operationName(right)));
  const mcp = value.groups.filter((group) => group.family === "mcp").reduce((sum, group) => sum + group.totals.attempts, 0);
  return <>
    <div className="dashboard-metrics">
      <Metric label="Calls" value={count(totals.attempts)} detail={`${count(mcp)} through MCP`} />
      <Metric label="Failure rate" value={totals.failureRate === null ? "No results" : percent(totals.failureRate)} detail={`${count(totals.failed)} of ${count(totals.knownResults)} finished calls`} />
      <Metric label="Denied" value={count(totals.denied)} detail="Blocked by approval or policy" />
      <Metric label="Unresolved" value={count(totals.stopped + totals.partial + totals.unconfirmed + totals.unknown)} detail="Stopped, partial, unconfirmed or unknown" />
    </div>
    <div className="dashboard-badges">
      {value.window.excludedUncertainTimeCalls > 0 && <WarningBadge>{callCount(value.window.excludedUncertainTimeCalls)} without a verified date excluded</WarningBadge>}
      {totals.unmeasuredAttempts > 0 && <WarningBadge>{callCount(totals.unmeasuredAttempts)} without timing</WarningBadge>}
      <AboutNumbers>Failure rate is failed calls out of completed and failed ones. Denied, stopped, partial and unknown calls count as neither.</AboutNumbers>
    </div>
    {!groups.length ? <div className="dashboard-empty-state"><h3>No tool or MCP calls in this range</h3><p>Tool and MCP outcomes appear after an agent turn uses a tool. Widen the range or pick another project.</p></div> :
      <section className="dashboard-table" aria-label="Tool and MCP outcomes"><h3>Tools and MCP servers</h3><div className="chart-data"><table>
        <thead><tr><th>Tool</th><th>Calls</th><th>Failed</th><th>Failure rate</th><th>Denied</th><th>Mean time</th></tr></thead>
        <tbody>{groups.map((group) => <tr key={JSON.stringify([group.family, group.serverId, group.name, group.actor])}><td>{operationName(group)}</td><td>{count(group.totals.attempts)}</td><td>{count(group.totals.failed)}</td>
          <td>{group.totals.failureRate === null ? "No results" : percent(group.totals.failureRate)}</td><td>{count(group.totals.denied)}</td>
          <td>{group.totals.elapsedSamples ? duration(group.totals.observedWallMs / group.totals.elapsedSamples) : "Not measured"}</td></tr>)}</tbody>
      </table></div></section>}
  </>;
}
