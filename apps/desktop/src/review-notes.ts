import { activeReviewRun, isAgentHarnessModel, REVIEW_LIMITS, type ModelInfo, type ReviewDiffEntry, type ReviewDiffLine, type ReviewNote, type ReviewPreview, type ReviewPullRequestState, type ReviewRun, type ReviewSide, type Snapshot } from "@moguri-dev/sdk";

/** Shown wherever a review can be started or its model is chosen (D126). */
export const REVIEW_AGENT_SCOPE = "The review agent sees only the change, its changed files, the work item and the repository's rules. It never sees this chat, its plan, your notes or memory.";
/** The same for a review of a pull request itself (D104): its text is not sent either. */
export const PULL_REQUEST_REVIEW_SCOPE = "The review agent sees only the change, its changed files, the linked work items and the base branch's rules. It never sees the pull request's title, description or comments, any chat, your notes or memory.";
export const REVIEW_ADVICE = "Findings are advice, never an approval.";

/** Models a review can run on: hosted and local ones. Agent harnesses and Kupo are refused by the service. */
export const reviewModels = (models: readonly ModelInfo[]): ModelInfo[] => models.filter((model) => !model.synthetic && !isAgentHarnessModel(model));

export const NOTE_STATES = ["open", "sent", "outdated", "resolved"] as const;
export const NOTE_STATE_LABELS: Record<ReviewNote["state"], string> = { open: "Open", sent: "Sent to the agent", outdated: "Outdated", resolved: "Resolved" };
/** Notes by state in the order the panel lists them, each oldest first. */
export function groupReviewNotes(notes: readonly ReviewNote[]): { state: ReviewNote["state"]; label: string; notes: ReviewNote[] }[] {
  return NOTE_STATES.map((state) => ({ state, label: NOTE_STATE_LABELS[state],
    notes: notes.filter((note) => note.state === state).sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)) })).filter((group) => group.notes.length > 0);
}
/** The open notes one message carries, oldest first: the service takes a bounded number at once. */
export function sendableReviewNotes(notes: readonly ReviewNote[]): { ids: string[]; label: string } {
  const open = groupReviewNotes(notes).find((group) => group.state === "open")?.notes ?? [], ids = open.slice(0, REVIEW_LIMITS.sendNotes).map((note) => note.id);
  return { ids, label: ids.length < open.length ? `Send the first ${ids.length} of ${open.length} open notes` : `Send ${open.length ? `${open.length} ` : ""}open note${open.length === 1 ? "" : "s"}` };
}
/** Runs newest first, whatever order they arrived in. */
export const newestReviewRuns = (runs: readonly ReviewRun[]): ReviewRun[] => [...runs].sort((a, b) => b.startedAt.localeCompare(a.startedAt) || b.id.localeCompare(a.id));

export interface ReviewedPullRequest { repository: string; number: number; open: number; outdated: number; status: ReviewRun["status"] | null }
/** A project's pull requests with a review or notes of their own, the latest one first. They stay listed after the pull request is closed. */
export function reviewedPullRequests(snapshot: Pick<Snapshot, "reviewNotes" | "reviewRuns">, projectId: string): ReviewedPullRequest[] {
  const found = new Map<number, ReviewedPullRequest & { at: string }>();
  const entry = (value: Pick<ReviewNote, "sessionId" | "projectId" | "target">, at: string) => {
    if (value.sessionId !== null || value.projectId !== projectId || value.target.kind !== "pull-request") return null;
    const { repository, number } = value.target, current = found.get(number) ?? { repository, number, open: 0, outdated: 0, status: null, at };
    if (at >= current.at) Object.assign(current, { at, repository });
    found.set(number, current);
    return current;
  };
  for (const run of newestReviewRuns(snapshot.reviewRuns ?? [])) {
    const current = entry(run, run.startedAt);
    if (current && (current.status === null || activeReviewRun(run))) current.status = run.status;
  }
  for (const note of snapshot.reviewNotes ?? []) {
    const current = entry(note, note.createdAt);
    if (current && note.state === "open") current.open++;
    if (current && note.state === "outdated") current.outdated++;
  }
  return [...found.values()].sort((a, b) => b.at.localeCompare(a.at) || b.number - a.number).map(({ at: _at, ...value }) => value);
}
export const reviewedPullRequestSummary = (value: ReviewedPullRequest): string => [value.status ? `review ${RUN_STATUS_LABELS[value.status].toLowerCase()}` : "",
  `${value.open} open note${value.open === 1 ? "" : "s"}`, value.outdated ? `${value.outdated} outdated` : ""].filter(Boolean).join(", ");

/** Who wrote a note. Text from GitHub or the review agent is never shown as the user's. */
export const reviewNoteAuthor = (author: ReviewNote["author"]): string => author.kind === "user" ? "You" : author.kind === "review-agent" ? "Review agent" :
  author.kind === "pull-request-check" ? "Failed check on GitHub" : "Review thread on GitHub";
export const SEVERITY_LABELS: Record<NonNullable<ReviewNote["severity"]>, string> = { blocker: "Blocker", issue: "Issue", suggestion: "Suggestion" };

/** The side and line a note on one diff row is anchored to. A removed line is on the old side. */
export function rowAnchor(line: ReviewDiffLine): { side: ReviewSide; line: number } | null {
  const side: ReviewSide = line.kind === "delete" ? "old" : "new", number = side === "old" ? line.old : line.new;
  return number === null ? null : { side, line: number };
}

const bytes = (value: number) => value < 1024 ? `${value} B` : `${(value / 1024).toFixed(value < 10 * 1024 ? 1 : 0)} KiB`;
const usd = (value: number) => value < 0.01 ? "under $0.01" : `about $${value.toFixed(2)}`;
const shortSha = (sha: string) => sha.slice(0, 8);
/** A pull request as GitHub showed it at the last read, for the header of its review. */
export function pullRequestReviewFacts(state: ReviewPullRequestState): { label: string; value: string }[] {
  const label = { open: "Open", closed: "Closed", merged: "Merged", unknown: "Not read" }[state.state];
  return [
    { label: "State", value: state.state === "open" && state.draft ? "Draft" : label },
    ...(state.headSha ? [{ label: "Head", value: `${state.headRef ? `${state.headRef} at ` : ""}${shortSha(state.headSha)}` }] : []),
    ...(state.baseRef ? [{ label: "Base", value: state.baseRef }] : []),
    ...(state.fork ? [{ label: "Fork", value: state.fork === "deleted" ? "The fork it came from no longer exists" : state.fork }] : []),
  ];
}
/** Why a pull request cannot be reviewed now, or null when it can. The service checks the same again. */
export const pullRequestReviewBlock = (state: ReviewPullRequestState | null): string | null => !state ? "The pull request is not read yet." : state.state === "open" ? null :
  state.state === "unknown" ? "GitHub could not be read. Refresh to try again." : `This pull request is ${state.state}, so it is not reviewed. Its notes and earlier reviews stay readable.`;
/** The files of a review: how many of the change, and their names. */
export function reviewedFiles(files: readonly ReviewDiffEntry[]): string {
  const included = files.filter((file) => file.included), names = included.slice(0, 10).map((file) => file.path).join(", ");
  return `${included.length === files.length ? included.length : `${included.length} of ${files.length} changed`}${included.length ? `: ${names}${included.length > 10 ? ` and ${included.length - 10} more` : ""}` : ""}`;
}
/** The size of the picked files against the limit of one review. */
export function pickedReviewFiles(files: readonly ReviewDiffEntry[], picked: ReadonlySet<string>): { label: string; allowed: boolean } {
  const total = files.reduce((sum, file) => sum + (picked.has(file.path) ? file.bytes : 0), 0);
  return { label: `${picked.size} chosen, ${bytes(total)} of ${bytes(REVIEW_LIMITS.diffBytes)}`, allowed: picked.size > 0 && total <= REVIEW_LIMITS.diffBytes };
}
/** What the confirmation shows before a review starts: exactly what is sent and what it is estimated to cost. */
export function reviewPreviewFacts(preview: ReviewPreview, modelName: string | null, files: readonly ReviewDiffEntry[] = []): { label: string; value: string }[] {
  const { inputBytes: size, truncation } = preview;
  return [
    { label: "Model", value: modelName ?? preview.modelId ?? "None chosen" },
    { label: "Change", value: preview.target.kind === "local" ? "Local changes against the base branch" : `Pull request #${preview.target.number} of ${preview.target.repository}` },
    ...(preview.pullRequest ? pullRequestReviewFacts(preview.pullRequest) : []),
    ...(files.length ? [{ label: "Files", value: reviewedFiles(files) }] : []),
    ...(preview.workItems?.length ? [{ label: "Checked against", value: preview.workItems.map((item) => `${item.title} (${item.kind === "card" ? "Kanban card" : "issue"})`).join("; ") }] : []),
    ...(preview.skippedWorkItems?.length ? [{ label: "Linked but not read", value: preview.skippedWorkItems.join(" ") }] : []),
    { label: "Sent", value: `${bytes(size.total)}: diff ${bytes(size.diff)}, changed files ${bytes(size.files)}, work item ${bytes(size.workItem)}, repository rules ${bytes(size.rules)}` },
    { label: "Requests", value: preview.requests === 2 ? "2 (the first lets the reviewer pick the files it needs in full)" : "1" },
    { label: "Estimated tokens", value: preview.estimatedTokens === null ? "Unknown" : preview.estimatedTokens.toLocaleString("en-US") },
    { label: "Estimated cost", value: preview.estimatedUsd === null ? "Unknown: this model has no known price" : usd(preview.estimatedUsd) },
    ...(preview.missing.includes("work-item") ? [{ label: "Work item", value: "None linked, so no requirement is checked" }] : []),
    ...(preview.missing.includes("repository-rules") ? [{ label: "Repository rules", value: "None found" }] : []),
    ...(truncation.omittedFiles.length ? [{ label: "Files left out", value: truncation.omittedFiles.join(", ") }] : []),
    ...(truncation.unseenFiles?.length ? [{ label: "Not reviewed", value: `GitHub shows no text diff for ${truncation.unseenFiles.join(", ")}` }] : []),
    ...(truncation.workItemBytes !== null ? [{ label: "Work item", value: `Cut at ${bytes(truncation.workItemBytes)}` }] : []),
    ...(truncation.rulesBytes !== null ? [{ label: "Repository rules", value: `Cut at ${bytes(truncation.rulesBytes)}` }] : []),
  ];
}
export const reviewStartLabel = (preview: ReviewPreview): string => preview.estimatedUsd === null ? "Start review (cost unknown)" : `Start review (${usd(preview.estimatedUsd)})`;

export const RUN_STATUS_LABELS: Record<ReviewRun["status"], string> = { running: "Running", finished: "Finished", failed: "Failed", stopped: "Stopped", interrupted: "Interrupted by a restart" };
export const REQUIREMENT_LABELS: Record<NonNullable<ReviewRun["result"]>["requirements"][number]["status"], string> = { met: "Met", partly: "Partly met", missing: "Missing", "cannot-tell": "Cannot tell" };
