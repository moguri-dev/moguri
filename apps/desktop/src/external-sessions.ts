import { externalSessionTitle, type ExternalApproval, type ExternalHooksPreview, type ExternalSession, type ExternalStatus, type Snapshot } from "@moguri-dev/sdk";

/** Shown on every external permission request (D127): nothing but the user answers it. */
export const EXTERNAL_APPROVAL_RULE = "Only you answer this. Moguri's approval rules, Autopilot and Kupo never do.";

/** Whole seconds until Claude Code stops waiting for Moguri and asks in its own terminal. */
export const approvalSecondsLeft = (approval: Pick<ExternalApproval, "expiresAt">, now = Date.now()): number => Math.max(0, Math.ceil((Date.parse(approval.expiresAt) - now) / 1000));
export const approvalCountdown = (seconds: number): string => seconds > 0 ? `Claude Code asks in its own terminal in ${seconds} s.` : "Claude Code is asking in its own terminal now.";

/** Waiting permission requests with their session, soonest to expire first. */
export function waitingExternal(snapshot: Pick<Snapshot, "external">): { approval: ExternalApproval; session: ExternalSession | null }[] {
  const external = snapshot.external;
  return (external?.approvals ?? []).filter((approval) => approval.status === "waiting").sort((a, b) => a.expiresAt.localeCompare(b.expiresAt) || a.id.localeCompare(b.id))
    .map((approval) => ({ approval, session: external?.sessions.find((session) => session.id === approval.externalSessionId) ?? null }));
}
export const externalTitle = (session: ExternalSession | null): string => session ? externalSessionTitle(session) : "A Claude Code session";

/** One sentence on the watcher, listener and hook, for Settings. */
export function externalStatusText(status: ExternalStatus): string {
  if (!status.enabled) return "Off. No process is started and nothing listens.";
  const watch = !status.executable ? "Claude Code was not found on this computer." : status.watch?.status === "ok" ? "Listing Claude Code sessions." :
    status.watch ? `Listing sessions is ${status.watch.status}${status.watch.diagnostic ? `: ${status.watch.diagnostic}` : "."}` : "Waiting for the first listing.";
  const hook = !status.hooks?.installed ? "The hook is not installed, so there is no live activity and no way to answer or send a message." :
    status.listener.state === "listening" ? `The hook is installed and Moguri listens on port ${status.listener.port}.` :
    `The hook is installed but the listener is ${status.listener.state}${status.listener.diagnostic ? `: ${status.listener.diagnostic}` : "."}`;
  return `${watch} ${hook}`;
}
/** What the consent dialog says a hook change does, above the exact diff. */
export function hookChangeSummary(preview: ExternalHooksPreview): string {
  if (!preview.changes) return preview.action === "install" ? "Your Claude Code settings already hold this hook. Nothing would be written." : "Your Claude Code settings hold no Moguri hook. Nothing would be written.";
  return preview.action === "install" ?
    `Moguri adds one http hook for ${preview.events.length} Claude Code events to ${preview.settingsPath}. It calls Moguri on this computer only (port ${preview.port}).${preview.diff.includes("asyncRewake") ? " After each stop a small command also waits there, so a message from Moguri can wake the session." : ""}` :
    `Moguri removes only the hook it wrote from ${preview.settingsPath}. Everything else in the file stays.`;
}
