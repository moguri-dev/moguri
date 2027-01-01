import { useState } from "react";
import { claudeSignInNotice, type ClaudeInstallation, type MoguriSdk } from "@moguri-dev/sdk";
import { Alert } from "./Alert.tsx";
import { ClaudeSignIn } from "./ClaudeSignIn.tsx";
import { ClaudeUpdate } from "./ClaudeUpdate.tsx";
import { claudeVersionState } from "./claude-installation.ts";
import { Icon } from "./Icon.tsx";
import { SettingsInput } from "./SettingsFields.tsx";
import { dayTime } from "./times.tsx";

/** The installed Claude Code (D130): its version, the newest one, and its own updater. Progress and results come from the snapshot. */
export function ClaudeInstallationPanel({ sdk, installation, autoUpdate, disabled, setAutoUpdate }: {
  sdk: Pick<MoguriSdk, "models">; installation: ClaudeInstallation | null; autoUpdate: boolean; disabled: boolean; setAutoUpdate: (enabled: boolean) => void;
}) {
  const [refreshing, setRefreshing] = useState(false), [error, setError] = useState("");
  const update = installation?.update, last = update?.running ? null : update?.last;
  const refresh = async () => {
    setRefreshing(true); setError("");
    try { await sdk.models.refresh(); }
    catch (problem) { const message = problem instanceof Error ? problem.message : "Claude Code was not checked."; console.error("Claude Code refresh:", message); setError(message); }
    finally { setRefreshing(false); }
  };
  return <section className="claude-installation" aria-label="Installed Claude Code" aria-busy={refreshing || update?.running || undefined}>
    {installation && <>
      <dl className="facts"><dt>Installed version</dt><dd>{installation.version} <button type="button" className="claude-refresh" disabled={disabled || refreshing || update?.running} onClick={() => void refresh()}><Icon name="Refresh" />{refreshing ? "Refreshing..." : "Refresh"}</button></dd>
        <dt>Newest version</dt><dd>{installation.latest ? `${installation.latest} (${installation.channel} channel)` : "Not known"}</dd>
        <dt>State</dt><dd data-claude-outdated={installation.outdated || undefined}>{claudeVersionState(installation)}</dd></dl>
      <ClaudeUpdate sdk={sdk} installation={installation} disabled={disabled || refreshing} />
      <ClaudeSignIn sdk={sdk} installation={installation} disabled={disabled || refreshing || update?.running} primary={claudeSignInNotice(installation) !== null} />
      {last && last.outcome !== "failed" && <p className="fine-print" role="status">{last.outcome === "updated" ? `Updated from ${last.from} to ${last.to}` : `Claude Code ${last.to} was already current`}{last.automatic ? " automatically" : ""}, {dayTime(last.at)}.</p>}
      {installation.modelsDiagnostic && <Alert as="p" tone="warning" className="settings-warning" role="status">{installation.modelsDiagnostic}</Alert>}
    </>}
    {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}
    <label className="check-setting"><SettingsInput type="checkbox" role="switch" checked={autoUpdate} disabled={disabled} onChange={(event) => setAutoUpdate(event.target.checked)} />Update Claude Code automatically</label>
    <p className="fine-print">Off by default, because the install is yours. When on, Moguri runs the same update by itself once its own Claude Agent chats have finished. An install whose files are replaced also waits until no other Claude Code session is open.</p>
  </section>;
}
