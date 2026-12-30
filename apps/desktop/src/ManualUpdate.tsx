import { useState } from "react";
import type { ManualUpdate } from "@moguri-dev/sdk";
import { Alert } from "./Alert.tsx";
import { useCopyFeedback } from "./CopyButton.tsx";

const DISMISSED_KEY = "moguri.update.dismissed";
export const updateDismissed = (version: string, storage: Pick<Storage, "getItem"> = localStorage): boolean => storage.getItem(DISMISSED_KEY) === version;
export const dismissUpdate = (version: string, storage: Pick<Storage, "setItem"> = localStorage): void => storage.setItem(DISMISSED_KEY, version);

/** Why Moguri cannot install this version itself, the exact command that does, and its release notes. Moguri never runs the command. */
export function ManualUpdateDetails({ manual, onDismiss }: { manual: ManualUpdate; onDismiss?: () => void }) {
  const [error, setError] = useState(""), command = manual.command ?? "";
  const copy = useCopyFeedback(command, () => window.moguri.copyText(command));
  return <>
    <p className="fine-print">{manual.reason}</p>
    {manual.command && <><pre className="update-command" tabIndex={0} aria-label="Update command"><code>{manual.command}</code></pre>
      <p className="fine-print">Run it in a terminal. When it finishes, quit Moguri and open it again.</p></>}
    <div className="button-row">
      {manual.command && <button type="button" className="primary" aria-label="Copy update command" disabled={copy.pending} onClick={() => void copy.copy()}>{copy.copied ? "Copied" : "Copy"}</button>}
      <button type="button" onClick={() => { setError(""); void window.moguri.openExternal(manual.releaseNotesUrl).catch((failure: unknown) => setError(failure instanceof Error ? failure.message : "The release page could not open.")); }}>
        {manual.method === "download" ? "Open the release page" : "Release notes"}</button>
      {onDismiss && <button type="button" aria-label={`Dismiss Moguri ${manual.version}`} onClick={onDismiss}>Dismiss</button>}
    </div>
    <span className="sr-only" role="status">{copy.copied ? "Update command copied." : ""}</span>
    {(error || copy.error) && <Alert as="p" className="inline-error" role="alert">{error || copy.error}</Alert>}
  </>;
}

/** Shown in the app window until this version is installed or dismissed. A newer version is shown again. */
export function ManualUpdateBanner({ manual, onDismiss }: { manual: ManualUpdate; onDismiss: () => void }) {
  return <section className="update-ready update-manual app-banner" aria-labelledby="update-manual-title">
    <p id="update-manual-title"><strong>Moguri {manual.version} is available.</strong></p>
    <ManualUpdateDetails manual={manual} onDismiss={onDismiss} />
  </section>;
}
