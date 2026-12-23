import { hostIs } from "./host.ts";
import { SettingsHelp } from "./SettingsFields.tsx";
import { useEffect, useState } from "react";
import type { MoguriSdk, UpdateStatus } from "@moguri-dev/sdk";
import { Alert } from "./Alert.tsx";
import { UpdateActions } from "./UpdateActions.tsx";

export function UpdateSettings({ sdk, revision, disabled, onBusy, prepareMaintenance }: {
  sdk: MoguriSdk; revision: number; disabled: boolean; onBusy: (busy: boolean) => void; prepareMaintenance: () => Promise<void>;
}) {
  const [status, setStatus] = useState<UpdateStatus | null>(null), [error, setError] = useState("");
  useEffect(() => {
    let current = true;
    void sdk.application.updates.status().then((value) => { if (current) setStatus(value.update); })
      .catch((error: unknown) => { if (current) setError(error instanceof Error ? error.message : "Update status is unavailable."); });
    return () => { current = false; };
  }, [sdk, revision]);
  return <section aria-label="Application updates"><SettingsHelp label="More about this setting" target={<h3>GitHub updates</h3>}>Updates come from Moguri's public GitHub releases. No account or token is needed.</SettingsHelp>
    <p className="fine-print">Version: {status?.currentVersion ?? "checking..."}</p>
    {status?.diagnostic && !status.manual && hostIs !== "windows" && <Alert as="p" tone="warning" className="settings-warning">{status.diagnostic}</Alert>}
    {hostIs === "mac" && <Alert as="p" tone="warning" className="settings-warning">Development builds aren't notarized, so macOS may warn when an update installs. Moguri never bypasses Gatekeeper.</Alert>}
    <UpdateActions key={revision} sdk={sdk} disabled={disabled} prepareMaintenance={prepareMaintenance} onBusy={onBusy} />
    {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}
  </section>;
}
