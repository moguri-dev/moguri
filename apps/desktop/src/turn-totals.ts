import { agentHarnessName, agentHarnessOf, type TurnInfo, type UsageEstimate } from "@moguri-dev/sdk";

/** One amount: its known part, whether some of it is missing, and whether any of it is an estimate. */
export interface Amount { known: number; complete: boolean; estimated: boolean }
export interface TurnTotals { turns: number; input: Amount; output: Amount; usd: Amount; calls: number }

const amount = (exact: number | null, known: number, estimate: number | null | undefined, estimateKnown: number | undefined, preferEstimate: boolean): Amount => {
  if (!preferEstimate && exact !== null) return { known: exact, complete: true, estimated: false };
  if (estimate !== null && estimate !== undefined) return { known: estimate, complete: true, estimated: true };
  return preferEstimate && estimateKnown ? { known: estimateKnown, complete: false, estimated: true } : { known, complete: false, estimated: false };
};
const add = (a: Amount, b: Amount): Amount => ({ known: a.known + b.known, complete: a.complete && b.complete, estimated: a.estimated || b.estimated });
const none: Amount = { known: 0, complete: true, estimated: false };

/** What one turn's information card shows, as numbers. */
export function turnAmounts({ usage, estimate }: Pick<TurnInfo, "usage" | "estimate">): Omit<TurnTotals, "turns"> {
  const agent = estimate?.harnessCalls !== undefined;
  return { input: amount(usage.inputTokens, usage.knownInputTokens, estimate?.inputTokens, estimate?.knownInputTokens, agent),
    output: amount(usage.outputTokens, usage.knownOutputTokens, estimate?.outputTokens, estimate?.knownOutputTokens, agent),
    usd: amount(usage.estimatedUsd, usage.knownEstimatedUsd, estimate?.estimatedCalls ? estimate.estimatedUsd : null, estimate?.knownEstimatedUsd, Boolean(estimate?.estimatedCalls)),
    calls: usage.calls + (estimate?.harnessCalls ?? 0) };
}
/** The sum of every turn's card, so Insights always agrees with them. */
export const turnTotals = (turns: readonly Pick<TurnInfo, "usage" | "estimate">[]): TurnTotals => turns.map(turnAmounts).reduce<TurnTotals>((sum, turn) => ({ turns: sum.turns + 1,
  input: add(sum.input, turn.input), output: add(sum.output, turn.output), usd: add(sum.usd, turn.usd), calls: sum.calls + turn.calls }), { turns: 0, input: none, output: none, usd: none, calls: 0 });
export const amountText = (value: Amount, format: (known: number) => string): string =>
  value.complete ? `${value.estimated ? "~" : ""}${format(value.known)}` : value.known ? `${value.estimated ? "~" : ""}${format(value.known)} known + unknown` : "Not reported";

/** The agents (Claude Agent, Codex and so on) that ran part of a turn on their own account. Empty for a turn on an API or a local model. */
export const agentsOf = ({ models }: Pick<TurnInfo, "models">): string[] =>
  [...new Set(models.map((model) => agentHarnessOf(model.modelId)).filter((harness) => harness !== null && harness !== undefined).map((harness) => agentHarnessName(harness)))];
/** Turns grouped by who counted their tokens: each agent, or the API. */
export function totalsBySource(turns: readonly TurnInfo[]): { source: string; totals: TurnTotals }[] {
  const groups = new Map<string, TurnInfo[]>();
  for (const turn of turns) { const source = agentsOf(turn).join(" and ") || "API"; groups.set(source, [...groups.get(source) ?? [], turn]); }
  return [...groups].map(([source, list]) => ({ source, totals: turnTotals(list) }));
}
/** An agent's cost is what the same tokens would cost on the API. Its account may be a subscription, so it is not a price anyone pays. */
export const costLabel = (estimate: UsageEstimate | null | undefined): string => estimate?.harnessCalls ? "Alleged cost" : "Est. USD";
export const ALLEGED_COST = "What these tokens would cost at API prices. The agent runs on its own account, so this is not a bill.";
