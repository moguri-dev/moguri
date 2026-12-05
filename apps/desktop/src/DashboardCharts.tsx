import { useId, type ReactNode } from "react";
import type { BudgetTotals } from "@moguri-dev/sdk";
import { dollars } from "./BudgetControls.tsx";
import { InfoTip } from "./Tooltip.tsx";

export const count = (value: number) => value.toLocaleString();
export const callCount = (value: number) => `${count(value)} ${value === 1 ? "call" : "calls"}`;
export const percent = (value: number, digits = 1) => `${(value * 100).toFixed(digits)}%`;
export const duration = (ms: number | null) => ms === null ? "Not measured" : ms < 1000 ? `${Math.round(ms)} ms` : ms < 60_000 ? `${(ms / 1000).toFixed(1)} s` : `${(ms / 60_000).toFixed(1)} min`;
export const knownTokens = (totals: BudgetTotals) => `${count(totals.knownReportedTokens)}${totals.unknownTokenCalls ? " known" : ""}`;
const compactUsd = (value: number) => value >= 1000 ? new Intl.NumberFormat(undefined, { style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 2 }).format(value) : dollars(value);

/** A change against the previous equal range. Null means there is no comparable baseline, never a zero change. */
export interface Delta { text: string; direction: "up" | "down" | "flat" }
export function relativeDelta(current: number, previous: number | null): Delta | null {
  if (previous === null || previous === 0) return null;
  const change = (current - previous) / previous;
  return { text: `${change >= 0 ? "+" : ""}${(change * 100).toFixed(Math.abs(change) < 0.1 ? 1 : 0)}%`, direction: Math.abs(change) < 0.005 ? "flat" : change > 0 ? "up" : "down" };
}
export function pointDelta(current: number | null, previous: number | null): Delta | null {
  if (current === null || previous === null) return null;
  const change = (current - previous) * 100;
  return { text: `${change >= 0 ? "+" : ""}${change.toFixed(1)} pts`, direction: Math.abs(change) < 0.05 ? "flat" : change > 0 ? "up" : "down" };
}

export function Metric({ label, value, detail, delta, baseline }: { label: string; value: string; detail?: string; delta?: Delta | null; baseline?: string }) {
  return <div className="dashboard-metric"><span>{label}</span><strong data-word={/\d/.test(value) ? undefined : true}>{value}</strong>
    {delta !== undefined && <small className="metric-delta" data-direction={delta?.direction}>{delta ? `${delta.text} vs ${baseline ?? "previous range"}` : "No baseline"}</small>}
    {detail && <small>{detail}</small>}</div>;
}

/** One info affordance per view; accuracy notes live here instead of as running fine print. */
export function AboutNumbers({ children }: { children: ReactNode }) {
  return <InfoTip label="About these numbers"><span className="about-numbers">{children}</span></InfoTip>;
}

/** Compact inline warning badge for excluded, unattributed or unknown records. */
export function WarningBadge({ children }: { children: ReactNode }) {
  return <span className="dashboard-badge" role="note">{children}</span>;
}

export function Trend({ title, values, money = false }: { title: string; values: { date: string; value: number | null }[]; money?: boolean }) {
  const id = useId(), maximum = Math.max(0, ...values.flatMap((value) => value.value === null ? [] : [value.value])), max = maximum || 1;
  const x = (index: number) => 74 + (values.length < 2 ? 262 : index / (values.length - 1) * 524), y = (value: number) => 144 - value / max * 112;
  let previous = false;
  const path = values.map((point, index) => {
    if (point.value === null) { previous = false; return ""; }
    const instruction = `${previous ? "L" : "M"}${x(index).toFixed(2)},${y(point.value).toFixed(2)}`;
    previous = true; return instruction;
  }).join(" ");
  const format = (value: number) => money ? dollars(value) : count(value);
  return <section className="dashboard-chart" aria-label={title}><h3>{title}</h3>
    <svg viewBox="0 0 640 178" role="img" aria-labelledby={`${id}-title ${id}-description`}>
      <title id={`${id}-title`}>{title}</title><desc id={`${id}-description`}>{values.length} UTC dates. Missing reports are gaps, not zero. Exact values are in the chart data disclosure.</desc>
      {[0, 0.5, 1].map((tick) => <g key={tick}><line x1="74" x2="606" y1={y(tick * max)} y2={y(tick * max)} className="chart-grid" /><text x="66" y={y(tick * max) + 4} textAnchor="end">{money ? compactUsd(tick * max) : (tick * max).toLocaleString(undefined, { maximumFractionDigits: 1, notation: "compact" })}</text></g>)}
      <path d={path} className="chart-line" />
      {values.length <= 90 && values.map((point, index) => point.value === null ? null : <g key={point.date} className="chart-hover">
        <circle cx={x(index)} cy={y(point.value)} r="9" className="chart-hit" /><circle cx={x(index)} cy={y(point.value)} r="2.8" className="chart-point" />
        <title>{point.date}: {format(point.value)}</title></g>)}
      {values.length > 0 && [0, Math.floor((values.length - 1) / 2), values.length - 1].filter((value, index, all) => all.indexOf(value) === index).map((index) => <text key={index} x={x(index)} y="166" textAnchor="middle">{values[index]!.date.slice(5)}</text>)}
    </svg>
    <details><summary>Chart data</summary><div className="chart-data"><table><thead><tr><th>UTC date</th><th>{money ? "Estimated USD" : title}</th></tr></thead><tbody>{values.map((point) => <tr key={point.date}><td>{point.date}</td><td>{point.value === null ? "Not fully reported" : format(point.value)}</td></tr>)}</tbody></table></div></details>
  </section>;
}

export interface BreakdownRow { id: string; name: string; value: number; note?: string; action?: () => void; actionLabel?: string }
/** Top-N bar list. Rows beyond the limit are counted, not dropped silently. */
export function Breakdown({ title, rows, format, empty, limit }: { title: string; rows: BreakdownRow[]; format: (value: number) => string; empty: string; limit?: number }) {
  const sorted = [...rows].sort((left, right) => right.value - left.value || left.name.localeCompare(right.name)), shown = limit ? sorted.slice(0, limit) : sorted;
  const max = Math.max(1e-9, ...shown.map((row) => row.value));
  return <section className="dashboard-breakdown" aria-label={title}><h3>{title}</h3>{shown.length ? <ul>{shown.map((row) => <li key={row.id}>
    <div>{row.action ? <button type="button" className="quiet" title={row.name} aria-label={row.actionLabel} onClick={row.action}>{row.name}</button> : <span title={row.name}>{row.name}</span>}<strong>{format(row.value)}</strong></div>
    <div className="breakdown-track" aria-hidden="true"><span style={{ width: `${row.value / max * 100}%` }} /></div>
    {row.note && <small>{row.note}</small>}
  </li>)}</ul> : <p className="dashboard-empty">{empty}</p>}
    {sorted.length > shown.length && <p className="dashboard-more">{sorted.length - shown.length} more not shown</p>}</section>;
}

export const tokenRow = (id: string, name: string, totals: BudgetTotals): BreakdownRow => ({ id, name, value: totals.knownReportedTokens,
  ...(totals.unknownTokenCalls ? { note: `${totals.unknownTokenCalls} unknown reports; known tokens only` } : {}) });
export const costRow = (id: string, name: string, totals: BudgetTotals): BreakdownRow => ({ id, name, value: totals.knownEstimatedUsd,
  ...(totals.unpricedCalls ? { note: `${totals.unpricedCalls} unpriced calls; known estimate only` } : {}) });
