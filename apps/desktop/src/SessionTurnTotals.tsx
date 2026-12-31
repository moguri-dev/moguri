import type { TurnInfo } from "@moguri-dev/sdk";
import { ALLEGED_COST, amountText, costLabel, totalsBySource, turnTotals, type TurnTotals } from "./turn-totals.ts";
import { dollars } from "./BudgetControls.tsx";

const tokens = (totals: TurnTotals) => `${amountText(totals.input, (value) => value.toLocaleString())} in / ${amountText(totals.output, (value) => value.toLocaleString())} out`;

/** What every turn's information adds up to. Tokens an agent counted on its own account are kept apart from API ones. */
export function SessionTurnTotals({ turns }: { turns: TurnInfo[] }) {
  const totals = turnTotals(turns), sources = totalsBySource(turns), agents = sources.some(({ source }) => source !== "API");
  const label = agents ? sources.length > 1 ? "Estimated and alleged cost" : costLabel(turns[0]?.estimate) : "Est. USD";
  return <><h2>Usage</h2>{!turns.length ? <p className="fine-print">No turns yet.</p> : <dl className="facts" aria-label="Session usage">
    <dt>Turns</dt><dd>{totals.turns.toLocaleString()}</dd><dt>Model calls</dt><dd>{totals.calls.toLocaleString()}</dd>
    <dt>Tokens</dt><dd>{tokens(totals)}</dd>
    {agents && sources.map(({ source, totals }) => <div className="usage-source-row" key={source}><dt><span className="usage-source">{source}</span></dt><dd>{tokens(totals)}</dd></div>)}
    <dt>{label}</dt><dd title={agents ? ALLEGED_COST : undefined}>{amountText(totals.usd, dollars)}</dd></dl>}
    {agents && <p className="fine-print">{ALLEGED_COST}</p>}</>;
}
