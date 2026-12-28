import { useState } from "react";
import type { ClaudeInstallation, MoguriSdk } from "@moguri-dev/sdk";
import { Alert } from "./Alert.tsx";
import { claudeVersionState } from "./claude-installation.ts";
import { CopyButton } from "./CopyButton.tsx";
import { ModalDialog } from "./ModalDialog.tsx";
import { SettingsInput } from "./SettingsFields.tsx";
import { dayTime } from "./times.tsx";

function LastUpdate({ installation: { version, update: { last, running } } }: { installation: ClaudeInstallation }) {
  if (!last || running) return null;
  if (last.outcome === "failed") {
    return <Alert as="p" className="inline-error" role="alert" dismissKey={last.at}>{`${last.automatic ? "The automatic update" : "The update"} of Claude Code failed, so Claude Code ${version} stays in use. ${last.error ?? ""}`.trim()}</Alert>;
  }
  return <p className="fine-print" role="status">{last.outcome === "updated" ? `Updated from ${last.from} to ${last.to}` : `Claude Code ${last.to} was already current`}{last.automatic ? " automatically" : ""}, {dayTime(last.at)}.</p>;
}

/** The installed Claude Code (D130): its version, the newest one, and its own updater. Progress and results come from the snapshot. */
export function ClaudeInstallationPanel({ sdk, installation, autoUpdate, disabled, setAutoUpdate }: {
  sdk: Pick<MoguriSdk, "models">; installation: ClaudeInstallation | null; autoUpdate: boolean; disabled: boolean; setAutoUpdate: (enabled: boolean) => void;
}) {
  const [starting, setStarting] = useState(false), [error, setError] = useState(""), [unlisted, setUnlisted] = useState("");
  const start = async (confirmNoSessions?: true) => {
    setStarting(true); setError("");
    try { await sdk.models.updateClaude(confirmNoSessions ? { confirmNoSessions } : {}); setUnlisted(""); }
    catch (problem) {
      const message = problem instanceof Error ? problem.message : "The update was not started.";
      if (!confirmNoSessions && problem instanceof Error && "code" in problem && problem.code === "claude_update_unlisted") { setUnlisted(message); return; }
      console.error("Claude Code update:", message); setUnlisted(""); setError(message);
    } finally { setStarting(false); }
  };
  const update = installation?.update, wanted = installation && (installation.outdated || !installation.latest);
  return <section className="claude-installation" aria-label="Installed Claude Code" aria-busy={starting || update?.running || undefined}>
    {installation && update && <>
      <dl className="facts"><dt>Installed version</dt><dd>{installation.version}</dd>
        <dt>Newest version</dt><dd>{installation.latest ? `${installation.latest} (${installation.channel} channel)` : "Not known"}</dd>
        <dt>State</dt><dd data-claude-outdated={installation.outdated || undefined}>{claudeVersionState(installation)}</dd></dl>
      {update.running ? <p className="fine-print" role="status">{`Updating Claude Code${update.command ? ` with ${update.command}` : ""}. New Claude Agent turns wait until it has finished.`}</p> :
        wanted && update.available ? <div className="button-row"><button type="button" className={installation.outdated ? "primary" : undefined} disabled={disabled || starting} onClick={() => void start()}>
          {starting ? "Checking for running sessions..." : "Update Claude Code"}</button>
          {update.command && <span className="fine-print">Runs <code>{update.command}</code></span>}</div> :
          wanted && <div className="claude-manual-update">{update.reason && <p className="fine-print">{update.reason}</p>}
            {update.command && <p className="fine-print">To update, run this in your own terminal: <code aria-label="Claude Code update command">{update.command}</code> <CopyButton label="Copy the update command" text={update.command} /></p>}</div>}
      <LastUpdate installation={installation} />
      {installation.modelsDiagnostic && <Alert as="p" tone="warning" className="settings-warning" role="status">{installation.modelsDiagnostic}</Alert>}
    </>}
    {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}
    <label className="check-setting"><SettingsInput type="checkbox" role="switch" checked={autoUpdate} disabled={disabled} onChange={(event) => setAutoUpdate(event.target.checked)} />Update Claude Code automatically</label>
    <p className="fine-print">Off by default, because the install is yours. When on, Moguri runs the same update by itself while no Claude session is running.</p>
    {unlisted && <ModalDialog label="Update Claude Code" className="claude-update-confirm" busy={starting} close={() => setUnlisted("")}>
      <header><h2>Is every Claude Code session closed?</h2></header>
      <p>{unlisted}</p>
      <footer><button type="button" disabled={starting} onClick={() => setUnlisted("")}>Cancel</button>
        <button type="button" className="primary" disabled={starting} onClick={() => void start(true)}>All sessions are closed, update</button></footer>
    </ModalDialog>}
  </section>;
}
