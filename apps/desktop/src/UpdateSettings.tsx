import { SettingsAction, SettingsHelp, SettingsInput } from "./SettingsFields.tsx";
import { useEffect, useId, useState } from "react";
import { UPDATE_TOKEN_CREATION_URL, UPDATE_TOKEN_GUIDANCE, type MoguriSdk, type UpdateStatus } from "@moguri-dev/sdk";
import { Alert } from "./Alert.tsx";
import { UpdateActions } from "./UpdateActions.tsx";

const UPDATE_CREDENTIAL_LABELS: Record<UpdateStatus["credential"], string> = {
  unobserved: "not checked", configured: "saved", missing: "none, using public releases", failed: "couldn't be read",
};

export function UpdateSettings({ sdk, revision, disabled, onBusy, prepareMaintenance }: {
  sdk: MoguriSdk; revision: number; disabled: boolean; onBusy: (busy: boolean) => void; prepareMaintenance: () => Promise<void>;
}) {
  const [status, setStatus] = useState<UpdateStatus | null>(null), [token, setToken] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const setupDescription = useId();
  const [actionsBusy, setActionsBusy] = useState(false);
  useEffect(() => {
    let current = true;
    void sdk.application.updates.status().then((value) => { if (current) setStatus(value.update); })
      .catch((error: unknown) => { if (current) setError(error instanceof Error ? error.message : "Update status is unavailable."); });
    return () => { current = false; };
  }, [sdk, revision]);
  useEffect(() => { onBusy(busy || token.length > 0 || actionsBusy); return () => onBusy(false); }, [busy, token, actionsBusy, onBusy]);
  const run = async (action: () => Promise<void>) => {
    setBusy(true); setError("");
    try { await action(); } catch (error) { setError(error instanceof Error ? error.message : "The update action couldn't be confirmed. Nothing was retried."); }
    finally { setBusy(false); }
  };
  const operation = status?.operation, owned = Boolean(operation && ["checking", "downloading", "cancelling", "installing"].includes(operation.status));
  return <section aria-label="Application updates"><SettingsHelp label="More about this setting" target={<h3>GitHub updates</h3>}>Updates come from Moguri's public GitHub releases and need no token. While the release repository is private, or to raise GitHub's rate limit, save a fine-grained token with read-only Contents access. It stays separate from Copilot and the GitHub CLI.</SettingsHelp>
    <button type="button" disabled={busy} aria-describedby={setupDescription} onClick={() => void run(async () => { await window.moguri.openExternal(UPDATE_TOKEN_CREATION_URL); })}>Set up read-only update access</button>
    <p id={setupDescription} className="fine-print">Optional. Opens GitHub with read-only Contents access prefilled. Under Repository access, choose Only select repositories, then the Moguri release repository.</p>
    <details className="update-token-help"><summary>Create a token with the right permissions</summary><ol>{UPDATE_TOKEN_GUIDANCE.map((step) => <li key={step}>{step}</li>)}</ol></details>
    <p className="fine-print">Version: {status?.currentVersion ?? "checking..."} · Update token: {UPDATE_CREDENTIAL_LABELS[status?.credential ?? "unobserved"]}</p>
    <label className="setting-field">Release access token (optional)<SettingsInput type="password" aria-label="Release access token" autoComplete="off" value={token} disabled={disabled || busy || owned} onChange={(event) => setToken(event.target.value)} /></label>
    <div className="button-row"><button type="button" disabled={disabled || busy || owned || !token} onClick={() => void run(async () => {
      await sdk.application.updates.setToken(token); setToken(""); setStatus((await sdk.application.updates.status()).update);
    })} aria-label="Store release access token">Store</button>
      <button type="button" disabled={disabled || busy || owned || Boolean(token)} onClick={() => void run(async () => { setStatus((await sdk.application.updates.credential()).update); })} aria-label="Inspect updater credential">Inspect</button>
      <SettingsAction label="Remove updater credential" icon="Trash" disabled={disabled || busy || owned} onClick={() => void run(async () => { await sdk.application.updates.setToken(null); setToken(""); setStatus((await sdk.application.updates.status()).update); })} />
      <button type="button" disabled={busy || !token} onClick={() => setToken("")} aria-label="Discard token edit">Discard</button></div>
    {status?.diagnostic && <Alert as="p" tone="warning" className="settings-warning">{status.diagnostic}</Alert>}
    <Alert as="p" tone="warning" className="settings-warning">Development builds aren't notarized, so macOS may warn when an update installs. Moguri never bypasses Gatekeeper.</Alert>
    <UpdateActions key={revision} sdk={sdk} disabled={disabled || busy || Boolean(token)} prepareMaintenance={prepareMaintenance} onBusy={setActionsBusy} />
    {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}
  </section>;
}
