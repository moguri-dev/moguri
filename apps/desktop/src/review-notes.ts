import { isAgentHarnessModel, type ModelInfo, type ReviewDiffLine, type ReviewNote, type ReviewPreview, type ReviewRun, type ReviewSide } from "@moguri-dev/sdk";

/** Shown wherever a review can be started or its model is chosen (D126). */
export const REVIEW_AGENT_SCOPE = "The review agent sees only the change, its changed files, the work item and the repository's rules. It never sees this chat, its plan, your notes or memory.";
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
/** What the confirmation shows before a review starts: exactly what is sent and what it is estimated to cost. */
export function reviewPreviewFacts(preview: ReviewPreview, modelName: string | null): { label: string; value: string }[] {
  const { inputBytes: size, truncation } = preview;
  return [
    { label: "Model", value: modelName ?? preview.modelId ?? "None chosen" },
    { label: "Change", value: preview.target.kind === "local" ? "Local changes against the base branch" : `Pull request #${preview.target.number} of ${preview.target.repository}` },
    { label: "Sent", value: `${bytes(size.total)}: diff ${bytes(size.diff)}, changed files ${bytes(size.files)}, work item ${bytes(size.workItem)}, repository rules ${bytes(size.rules)}` },
    { label: "Requests", value: preview.requests === 2 ? "2 (the first lets the reviewer pick the files it needs in full)" : "1" },
    { label: "Estimated tokens", value: preview.estimatedTokens === null ? "Unknown" : preview.estimatedTokens.toLocaleString("en-US") },
    { label: "Estimated cost", value: preview.estimatedUsd === null ? "Unknown: this model has no known price" : usd(preview.estimatedUsd) },
    ...(preview.missing.includes("work-item") ? [{ label: "Work item", value: "None linked, so no requirement is checked" }] : []),
    ...(preview.missing.includes("repository-rules") ? [{ label: "Repository rules", value: "None found" }] : []),
    ...(truncation.omittedFiles.length ? [{ label: "Files left out", value: truncation.omittedFiles.join(", ") }] : []),
    ...(truncation.workItemBytes !== null ? [{ label: "Work item", value: `Cut at ${bytes(truncation.workItemBytes)}` }] : []),
    ...(truncation.rulesBytes !== null ? [{ label: "Repository rules", value: `Cut at ${bytes(truncation.rulesBytes)}` }] : []),
  ];
}
export const reviewStartLabel = (preview: ReviewPreview): string => preview.estimatedUsd === null ? "Start review (cost unknown)" : `Start review (${usd(preview.estimatedUsd)})`;

export const RUN_STATUS_LABELS: Record<ReviewRun["status"], string> = { running: "Running", finished: "Finished", failed: "Failed", stopped: "Stopped", interrupted: "Interrupted by a restart" };
export const REQUIREMENT_LABELS: Record<NonNullable<ReviewRun["result"]>["requirements"][number]["status"], string> = { met: "Met", partly: "Partly met", missing: "Missing", "cannot-tell": "Cannot tell" };
