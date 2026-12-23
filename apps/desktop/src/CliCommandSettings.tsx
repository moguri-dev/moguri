import { host, hostIs } from "./host.ts";
import { SettingsAction, SettingsHelp } from "./SettingsFields.tsx";
import { useEffect, useRef, useState } from "react";
import type { CliInstallationRequest, CliInstallationStatus } from "./cli-installation.ts";
import { Alert } from "./Alert.tsx";

export function CliCommandSettings({ onBusy }: { onBusy: (busy: boolean) => void }) {
  const [status, setStatus] = useState<CliInstallationStatus | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const generation = useRef(0);
  useEffect(() => { onBusy(busy); return () => onBusy(false); }, [busy, onBusy]);
  useEffect(() => {
    const request = ++generation.current;
    void window.moguri.cliInstallation({ action: "status" }).then((value) => { if (request === generation.current) setStatus(value); })
      .catch((error: unknown) => { if (request === generation.current) setError(error instanceof Error ? error.message : "The command installation could not be inspected."); });
    return () => { generation.current++; };
  }, []);
  const run = async (input: CliInstallationRequest) => {
    if (busy) return;
    const request = ++generation.current;
    setBusy(true); setError("");
    try {
      const value = await window.moguri.cliInstallation(input);
      if (request === generation.current) setStatus(value);
    } catch (error) {
      if (request === generation.current) setError(error instanceof Error ? error.message : "The command installation did not complete. Refresh the status before retrying.");
    } finally { if (request === generation.current) setBusy(false); }
  };
  const windows = hostIs === "windows";
  return <section aria-label="Command line installation">
    <SettingsHelp label="More about this setting" target={<h3>Command line</h3>}>{windows ?
      <>Adds the folder with the <code>moguri</code> command to the PATH of {host.osUser}. It needs no administrator rights and leaves your other PATH entries as they are.</> :
      <>Installs the <code>moguri</code> command for {host.osUser}. It needs no admin access and doesn't edit your shell files.</>}</SettingsHelp>
    {status && <p className="fine-print">Command: <code>{status.path}</code></p>}
    <Alert as="p" role="status">{status?.detail ?? "Reading command installation..."}</Alert>
    <div className="button-row">
      <button type="button" disabled={busy || !status?.available || status.state !== "absent"} aria-label="Install moguri command" onClick={() => void run({ action: "install" })}>Install</button>
      <SettingsAction label="Remove moguri command" icon="Trash" disabled={busy || !status?.digest} onClick={() => { if (status?.digest) void run({ action: "remove", expectedDigest: status.digest }); }} />
      <SettingsAction label="Refresh command status" icon="Refresh" disabled={busy} onClick={() => void run({ action: "status" })} />
    </div>
    {windows ? <p className="fine-print">Terminals that are already open keep the old PATH. Open a new one and run <code>moguri</code> to start the TUI.</p> : status?.onPath ? <p className="fine-print"><code>~/.local/bin</code> is already on your PATH. Run <code>moguri</code> in a new terminal to start the TUI. If you move the app, remove the command and install it again.</p> : <>
      <p className="fine-print">{status?.onPath === false ? <><code>~/.local/bin</code> is not on your PATH yet. Add it:</> : "After installing, add it to your shell's PATH:"}</p>
      <pre><code>{'export PATH="$HOME/.local/bin:$PATH"'}</code></pre>
      <p className="fine-print">Add that line to {hostIs === "mac" ? <code>~/.zshrc</code> : host.shellProfile} to keep it, then run <code>moguri</code> to start the TUI. If you move the app, remove the command and install it again.</p></>}
    {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}
  </section>;
}
