import type { HarnessCommand } from "./harness-commands.ts";
import { type ActivityEntry, type BudgetTotals, type ConversationNavigationEntry, type ExternalChatPart, type ExternalChatTool, type ExternalChatTurn, type ExternalChatUsage, type SessionPanel, type TurnInfo } from "@moguri-dev/sdk";

/** The side panels an external session fills. Terminal shows the commands it ran. Browser, Side chat and Work item belong to a Moguri chat, which taking over gives. */
export const EXTERNAL_PANELS: SessionPanel[] = ["Terminal", "Insights", "Code change", "Files", "Plan"];

const span = (start: string | null, end: string | null): number | null => start && end ? Math.max(0, Date.parse(end) - Date.parse(start)) : null;
const bytes = (text: string) => new TextEncoder().encode(text).byteLength;
/** A tool call or thought as the activity row of a normal chat. */
export function externalActivity(sessionId: string, turnId: string, part: ExternalChatTool | Extract<ExternalChatPart, { kind: "text" | "thought" }>, sequence: number): ActivityEntry {
  const base = { id: part.id, sessionId, turnId, stepId: null, messageId: null, sequence, updatedSequence: sequence, actor: "external" as const };
  if (part.kind !== "tool") return { ...base, source: "model", kind: "thought", label: "Thought", subject: null, status: "completed", startedAt: part.at, finishedAt: null, durationMs: null, durationBasis: "model-request",
    outputBytes: bytes(part.text), outputBasis: "retained-utf8", hasArguments: false, hasOutput: true };
  return { ...base, source: "tool", toolName: part.name, kind: part.activity, label: part.label, subject: part.subject, status: part.status, startedAt: part.startedAt, finishedAt: part.finishedAt,
    durationMs: span(part.startedAt, part.finishedAt), durationBasis: "observed-lifecycle", outputBytes: part.result === null || part.clipped ? null : bytes(part.result), outputBasis: "retained-utf8", hasArguments: true, hasOutput: part.result !== null };
}
export const externalResponse = (turn: ExternalChatTurn): string => turn.parts.flatMap((part) => part.kind === "text" ? [part.text] : []).join("\n\n");
export function externalUsage(turns: readonly ExternalChatTurn[]): ExternalChatUsage | null {
  return turns.reduce<ExternalChatUsage | null>((sum, { usage }) => !usage ? sum : !sum ? usage : { inputTokens: sum.inputTokens + usage.inputTokens, outputTokens: sum.outputTokens + usage.outputTokens,
    cacheReadTokens: sum.cacheReadTokens + usage.cacheReadTokens, cacheWriteTokens: sum.cacheWriteTokens + usage.cacheWriteTokens, calls: sum.calls + usage.calls }, null);
}
/** Moguri made none of these calls: its own totals are zero and Claude Code's report is the estimate, as for a chat on the Claude Agent harness. */
const NO_OWN_USAGE: BudgetTotals = { calls: 0, reportedTokens: 0, knownReportedTokens: 0, unknownTokenCalls: 0, plannedHolds: 0, plannedHeldTokens: 0, plannedHeldUsd: 0, heldTokens: 0, unboundedTokenCalls: 0, estimatedUsd: null, knownEstimatedUsd: 0,
  heldUsd: 0, unpricedCalls: 0, providerReportedUsd: null, billedUsd: null, requestMs: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, knownInputTokens: 0, knownOutputTokens: 0, knownCacheReadTokens: 0,
  knownCacheWriteTokens: 0, unknownCacheReadCalls: 0, unknownCacheWriteCalls: 0, observedOutputTokensPerSecond: null, measuredStreamCalls: 0, unmeasuredStreamCalls: 0, observedStreamMs: 0, observedOutputTokens: 0, meanFirstOutputMs: null, firstOutputSamples: 0 };
export function externalTurnInfo(sessionId: string, turn: ExternalChatTurn, contextTokens: number | null): TurnInfo {
  const { usage } = turn;
  return { sessionId, turnId: turn.id, startedAt: turn.startedAt, finishedAt: turn.finishedAt, durationMs: span(turn.startedAt, turn.finishedAt), outcome: "Not reported",
    models: turn.models.map((modelId) => ({ modelId, providerId: "anthropic", role: "solver" })), usage: NO_OWN_USAGE, context: contextTokens === null ? null : { estimatedTokens: contextTokens, window: null }, responseBytes: bytes(externalResponse(turn)),
    ...(usage ? { estimate: { inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, estimatedUsd: null, knownInputTokens: usage.inputTokens, knownOutputTokens: usage.outputTokens, knownEstimatedUsd: 0, estimatedCalls: usage.calls,
      cacheReadTokens: usage.cacheReadTokens, cacheWriteTokens: usage.cacheWriteTokens, harnessCalls: usage.calls } } : {}) };
}
export const externalNavigation = (profileId: string, sessionId: string, turns: readonly ExternalChatTurn[]): ConversationNavigationEntry[] => turns.flatMap((turn, index) => turn.prompt && !turn.prompt.automatic ?
  [{ kind: "prompt" as const, id: `prompt-${turn.id}`, profileId, sessionId, turnId: turn.id, messageId: turn.id, messageIndex: index, timestamp: turn.prompt.at ?? "", text: turn.prompt.text || "Image" }] : []);
/** The shell commands of an external session, oldest first, for the same read-only view as an agent's commands in a normal chat. */
export const externalCommands = (turns: readonly ExternalChatTurn[]): HarnessCommand[] => turns.flatMap((turn) => turn.parts.flatMap((part) => {
  if (part.kind !== "tool" || part.activity !== "command") return [];
  return [{ id: part.id, harness: "claude-agent" as const, command: part.subject ?? part.arguments, status: part.status === "unknown" ? "not reported" : part.status,
    output: `${part.result ?? ""}${part.clipped && part.result ? "\n[cut here; the whole output is in Claude Code]" : ""}`, timestamp: part.startedAt ?? turn.startedAt ?? "" }];
}));
