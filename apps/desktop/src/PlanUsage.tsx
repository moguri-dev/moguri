import { useEffect, useRef, useState } from "react";
import { DEFAULT_PLAN_WARNING_PERCENT, describePlanSummary, describePlanWindow, planUsageSummary, planWarnings, planWindowLabel, planWindowUsed,
  type MoguriSdk, type PlanSubscription, type Snapshot } from "@moguri-dev/sdk";
import { Alert } from "./Alert.tsx";
import { AnchoredMenu } from "./AnchoredMenu.tsx";
import { Icon } from "./Icon.tsx";
import { Tooltip } from "./Tooltip.tsx";

const STALE_MS = 5 * 60_000, RADIUS = 7, CIRCUMFERENCE = 2 * Math.PI * RADIUS, MAX_TIMER_MS = 2 ** 31 - 1;
const message = (error: unknown) => error instanceof Error ? error.message : "Plan usage couldn't be read.";
const when = (value: string) => new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
const plans = (snapshot: Snapshot): PlanSubscription[] => snapshot.planUsage ?? [];

/** The current time, updated on each snapshot and when the next limit resets, so an old report stops counting without polling. */
function useResetClock(subscriptions: PlanSubscription[]): number {
  const [, update] = useState(0), now = Date.now();
  const next = Math.min(...subscriptions.flatMap(({ windows }) => windows.map((window) => window.resetsAt ? Date.parse(window.resetsAt) : Infinity)).filter((time) => time > now));
  useEffect(() => {
    if (!Number.isFinite(next)) return;
    const timer = setTimeout(() => update((value) => value + 1), Math.min(MAX_TIMER_MS, Math.max(0, next - Date.now()) + 50));
    return () => clearTimeout(timer);
  }, [next]);
  return now;
}

/** D104. What is left over all signed-in subscriptions, as their own providers reported it; a click shows each one. */
export function PlanUsageButton({ sdk, snapshot }: { sdk: MoguriSdk; snapshot: Snapshot }) {
  const button = useRef<HTMLButtonElement>(null), [open, setOpen] = useState(false);
  const subscriptions = plans(snapshot), now = useResetClock(subscriptions);
  if (!subscriptions.length) return null;
  const summary = planUsageSummary(subscriptions, now, snapshot.settings.values.interactions.planWarningPercent), text = describePlanSummary(summary);
  const label = `${summary.leftPercent === null ? text : `Plan usage: ${text}`}${summary.warning ? ". A limit is nearly used" : ""}`;
  return <>
    <Tooltip content={label} dismissOnClick><button ref={button} type="button" className="icon-button" aria-label={label} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
      <PlanRing left={summary.leftPercent} warning={summary.warning} /></button></Tooltip>
    {open && <AnchoredMenu label="Plan usage" trigger={button} close={() => setOpen(false)}><PlanUsageDetails sdk={sdk} snapshot={snapshot} now={now} /></AnchoredMenu>}
  </>;
}

/** The circle empties as plans are used. Unknown is a dashed outline, so it looks neither full nor empty. */
export function PlanRing({ left, warning }: { left: number | null; warning: boolean }) {
  return <svg className="plan-ring" viewBox="0 0 18 18" aria-hidden="true" data-unknown={left === null || undefined} data-plan-warning={warning || undefined}>
    <circle cx="9" cy="9" r={RADIUS} />
    {left !== null && left > 0 && <circle className="plan-ring-left" cx="9" cy="9" r={RADIUS} strokeDasharray={`${left / 100 * CIRCUMFERENCE} ${CIRCUMFERENCE}`} />}
  </svg>;
}

export function PlanUsageDetails({ sdk, snapshot, now }: { sdk: MoguriSdk; snapshot: Snapshot; now: number }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), subscriptions = plans(snapshot);
  const threshold = snapshot.settings.values.interactions.planWarningPercent ?? DEFAULT_PLAN_WARNING_PERCENT;
  const summary = planUsageSummary(subscriptions, now, threshold), refreshable = subscriptions.filter((subscription) => subscription.refreshable);
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true); setError("");
    try { await action(); } catch (failure) { setError(message(failure)); } finally { setBusy(false); }
  };
  useEffect(() => {
    const fresh = (value: string | undefined) => value !== undefined && Date.now() - Date.parse(value) < STALE_MS;
    if (refreshable.some((subscription) => !fresh(subscription.report?.observedAt ?? subscription.windows[0]?.observedAt))) void run(() => sdk.models.refreshPlanUsage());
    // Once per opening; the button reads again.
  }, [sdk]);
  const warnAt = (planWarningPercent: number) => run(async () => {
    const { values, revision } = snapshot.settings;
    await sdk.settings.update({ ...values, interactions: { ...values.interactions, planWarningPercent } }, revision);
  });
  return <div className="plan-usage" aria-busy={busy}>
    <header><strong>{describePlanSummary(summary)}</strong>
      {refreshable.length > 0 && <button type="button" className="icon-button" aria-label="Refresh plan usage" title="Refresh" aria-disabled={busy}
        onClick={() => { if (!busy) void run(() => sdk.models.refreshPlanUsage()); }}><Icon name="Refresh" /></button>}</header>
    {summary.estimate && <p className="fine-print">The average of your plans, each counted the same.</p>}
    {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}
    {subscriptions.map((subscription) => <Subscription key={subscription.id} subscription={subscription} now={now} threshold={threshold} />)}
    <label className="setting-field">Warn when a limit reaches<select aria-label="Plan warning" value={threshold} onChange={(event) => void warnAt(Number(event.target.value))}>
      {[...new Set([50, 60, 70, 80, 90, 95, threshold])].sort((a, b) => a - b).map((value) => <option key={value} value={value}>{value}% used</option>)}</select></label>
  </div>;
}

function Subscription({ subscription, now, threshold }: { subscription: PlanSubscription; now: number; threshold: number }) {
  const { name, plan, windows, report, error, source } = subscription, warnings = planWarnings(subscription, now, threshold);
  return <section aria-label={`${name} plan`}>
    <h3>{name}{plan && <small> {plan}</small>}</h3>
    {windows.map((window) => {
      const label = planWindowLabel(window), used = planWindowUsed(window, now), text = describePlanWindow(window, now);
      return <div key={window.id} className="plan-window" data-plan-warning={warnings.includes(window) || undefined}>
        <div><span>{label}</span><span>{text}</span></div>
        {used !== null && <div className="plan-window-bar" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(used)} aria-valuetext={text}>
          <span style={{ width: `${used}%` }} /></div>}
        <span className="fine-print">{window.resetsAt && Date.parse(window.resetsAt) > now ? `Resets ${when(window.resetsAt)}. ` : ""}Reported {when(window.observedAt)}.</span>
      </div>;
    })}
    {report && <><pre tabIndex={0} aria-label={`${name} usage report`}>{report.text}</pre><span className="fine-print">Reported {when(report.observedAt)}.</span></>}
    {!windows.length && !report && <p>Unknown</p>}
    {error && <p className="fine-print">The last read failed: {error}</p>}
    <p className="fine-print">{source}</p>
  </section>;
}
