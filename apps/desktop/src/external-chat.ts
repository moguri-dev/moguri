import { joinExternalChat, type ActivityEntry, type BudgetTotals, type ConversationNavigationEntry, type ExternalChat, type ExternalChatPart, type ExternalChatTool, type ExternalChatTurn, type ExternalChatUsage, type MoguriSdk, type SessionPanel, type TurnInfo } from "@moguri-dev/sdk";

/** The side panels an external session fills. Terminal, Browser, Side chat and Work item belong to a Moguri chat, which taking over gives. */
export const EXTERNAL_PANELS: SessionPanel[] = ["Insights", "Code change", "Files", "Plan"];
const REFRESH_MS = 3000, GAP_PAGES = 10;

export interface ExternalChatState { chat: ExternalChat | null; error: string; loading: boolean; loadingEarlier: boolean }

/** Turns that did not change keep their object, so only the turn that grows is drawn again. */
export function keepTurns(shown: ExternalChat | null, next: ExternalChat): ExternalChat {
  if (!shown) return next;
  const before = new Map(shown.turns.map((turn) => [turn.id, turn]));
  return { ...next, turns: next.turns.map((turn) => { const old = before.get(turn.id); return old && JSON.stringify(old) === JSON.stringify(turn) ? old : turn; }) };
}

/** One external session's chat, read from the service while something shows it. The chat and its side panels share one feed. */
export class ExternalChatFeed {
  #state: ExternalChatState = { chat: null, error: "", loading: true, loadingEarlier: false };
  #listeners = new Set<() => void>();
  /** The newest page, whose start stays fixed while it grows, and everything loaded before it. */
  #tail: ExternalChat | null = null;
  #earlier: ExternalChat | null = null;
  #work: Promise<void> = Promise.resolve();
  #queued = false;
  #timer: ReturnType<typeof setInterval> | null = null;
  constructor(readonly sdk: Pick<MoguriSdk, "external">, readonly id: string) {}

  getState = (): ExternalChatState => this.#state;
  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    if (!this.#timer) {
      this.#timer = setInterval(() => { if (!globalThis.document?.hidden) void this.refresh(); }, REFRESH_MS);
      void this.refresh();
    }
    return () => {
      this.#listeners.delete(listener);
      if (!this.#listeners.size && this.#timer) { clearInterval(this.#timer); this.#timer = null; }
    };
  };
  refresh = (): Promise<void> => {
    if (this.#queued) return this.#work;
    this.#queued = true;
    return this.#run(async () => { this.#queued = false; await this.#readTail(); });
  };
  loadEarlier = (): Promise<void> => {
    if (this.#state.loadingEarlier) return this.#work;
    this.#set({ loadingEarlier: true });
    return this.#run(async () => {
      try {
        const first = this.#earlier ?? this.#tail;
        if (first?.nextBefore == null) return;
        const page = await this.sdk.external.chat(this.id, { before: first.nextBefore });
        if (page) this.#earlier = this.#earlier ? joinExternalChat(page, this.#earlier) : page;
      } finally { this.#set({ loadingEarlier: false }); }
      this.#show();
    });
  };
  #run(action: () => Promise<void>): Promise<void> {
    this.#work = this.#work.then(action).then(() => { if (this.#state.error || this.#state.loading) this.#set({ error: "", loading: false }); }, (problem: unknown) => {
      const error = problem instanceof Error ? problem.message : "Claude Code's transcript could not be read.";
      if (error !== this.#state.error) console.error("External session transcript:", error);
      this.#set({ error, loading: false });
    });
    return this.#work;
  }
  async #readTail() {
    const tail = this.#tail, from = tail?.nextBefore ?? 0;
    const next = await this.sdk.external.chat(this.id, tail ? { known: tail.version, from } : {});
    if (!next) return;
    const start = next.nextBefore ?? 0;
    // A transcript that got shorter is another file: what was loaded before it no longer belongs to it.
    if (tail && start < from) this.#earlier = null;
    // More arrived than one page holds: what lies between the two starts joins the earlier part.
    if (tail && start > from) {
      const gap = await this.#between(from, start);
      this.#earlier = gap && (this.#earlier ? joinExternalChat(this.#earlier, gap) : gap);
    }
    this.#tail = next; this.#show();
  }
  async #between(from: number, before: number): Promise<ExternalChat | null> {
    let joined: ExternalChat | null = null, start = before;
    for (let count = 0; count < GAP_PAGES && start > from; count++) {
      const page = await this.sdk.external.chat(this.id, { before: start, from });
      if (!page || (page.nextBefore ?? 0) >= start) return null;
      joined = joined ? joinExternalChat(page, joined) : page; start = page.nextBefore ?? 0;
    }
    return start === from ? joined : null;
  }
  #show() {
    if (!this.#tail) return;
    this.#set({ chat: keepTurns(this.#state.chat, this.#earlier ? joinExternalChat(this.#earlier, this.#tail) : this.#tail) });
  }
  #set(change: Partial<ExternalChatState>) {
    this.#state = { ...this.#state, ...change };
    for (const listener of this.#listeners) listener();
  }
}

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
