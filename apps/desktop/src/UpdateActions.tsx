import { useEffect, useState } from "react";
import type { MoguriSdk, UpdateInstallReview, UpdateProgress, UpdateStatus } from "@moguri-dev/sdk";
import { Alert } from "./Alert.tsx";
import { hostIs } from "./host.ts";
import { ManualUpdateDetails } from "./ManualUpdate.tsx";
import { newestUpdate } from "./newest-update.ts";
import { SettingsHelp } from "./SettingsFields.tsx";

const RELEASES_URL = "https://github.com/moguri-dev/moguri/releases";
const POLL_MS = 1500;
const ACTIVE = ["checking", "downloading", "cancelling", "installing"];

/** Plain-language state of the latest update operation. */
export function updateSummary(status: UpdateStatus | null): string {
  const operation = status?.operation;
  if (!status) return "Reading update status…";
  if (!operation) return `Moguri ${status.currentVersion}. Not checked for updates yet.`;
  const version = operation.release?.manifest.version;
  switch (operation.status) {
    case "checking": return "Checking for updates…";
    case "downloading": return `${status.progress?.phase === "patching" ? "Patching to" : status.progress?.phase === "verifying" ? "Verifying" : "Downloading"} Moguri ${version ?? "update"}…`;
    case "cancelling": return "Cancelling the update…";
    case "ready": return `Moguri ${version} is downloaded and verified.`;
    case "installing": return `Installing Moguri ${version}…`;
    case "installed": return `Moguri ${version ?? status.currentVersion} is installed.`;
    case "completed": return operation.available && status.manual ? `Moguri ${operation.available} is available.` : operation.installation && version && version !== status.currentVersion ? `Moguri ${version} is installed.` : `Moguri ${status.currentVersion} is up to date.`;
    case "cancelled": return "The update was cancelled.";
    default: return operation.diagnostic ?? "The update didn't finish. Check again.";
  }
}

const megabytes = (bytes: number) => `${(bytes / 1_048_576).toFixed(bytes < 10_485_760 ? 1 : 0)} MB`;
/** "42% · 31 of 74 MB · 120 MB reused from this version": the download or patch as it runs. */
export function updateProgressText(progress: UpdateProgress): string {
  if (progress.totalBytes <= 0) return progress.phase === "checking" ? "Checking…" : "Starting…";
  const reused = progress.reusedBytes > 0 ? ` · ${megabytes(progress.reusedBytes)} reused from this version` : "";
  return `${progress.percent}% · ${megabytes(progress.receivedBytes)} of ${megabytes(progress.totalBytes)}${reused}`;
}

/**
 * Check for updates, then install the verified download and restart, as separate explicit steps (D85).
 * "Install update" looks for a version that came out since, re-verifies the staged download and shows what will change; "Restart to install" replaces the app.
 */
export function UpdateActions({ sdk, disabled, prepareMaintenance, onBusy }: {
  sdk: MoguriSdk; disabled: boolean; prepareMaintenance: () => Promise<void>; onBusy?: (busy: boolean) => void;
}) {
  const [status, setStatus] = useState<UpdateStatus | null>(null), [review, setReview] = useState<UpdateInstallReview | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const operation = status?.operation, owned = Boolean(operation && ACTIVE.includes(operation.status));
  const refresh = async () => setStatus((await sdk.application.updates.status()).update);
  useEffect(() => {
    let current = true;
    const load = () => { void sdk.application.updates.status().then((value) => { if (current) setStatus(value.update); })
      .catch((failure: unknown) => { if (current) setError(failure instanceof Error ? failure.message : "Update status is unavailable."); }); };
    load();
    const timer = owned ? setInterval(load, POLL_MS) : undefined;
    return () => { current = false; if (timer) clearInterval(timer); };
  }, [sdk, owned]);
  useEffect(() => { onBusy?.(busy || Boolean(review)); return () => onBusy?.(false); }, [busy, review, onBusy]);
  useEffect(() => { if (review && (operation?.id !== review.id || operation.status !== "ready")) setReview(null); }, [operation, review]);
  const run = async (action: () => Promise<void>) => {
    setBusy(true); setError("");
    try { await action(); } catch (failure) { setError(failure instanceof Error ? failure.message : "The update action couldn't be confirmed. Nothing was retried."); }
    finally { setBusy(false); }
  };
  const ready = operation?.status === "ready";
  if (hostIs === "windows" && status && !status.enabled) return <div className="update-actions">
    <p role="status">Moguri {status.currentVersion}.</p>
    <p className="fine-print">Moguri can't check for or install updates on Windows yet. To update, download the newest installer from the releases page and run it. It replaces this version and keeps your data.</p>
    <div className="button-row"><button type="button" onClick={() => void run(() => window.moguri.openExternal(RELEASES_URL))}>Open the releases page</button></div>
    {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}
  </div>;
  return <div className="update-actions" data-update-status={operation?.status}>
    <p role="status">{updateSummary(status)}{operation?.diagnostic && !operation.available && !["failed", "partial"].includes(operation.status) ? ` ${operation.diagnostic}` : ""}</p>
    {status?.progress && owned && <div className="update-progress">
      <progress max={100} value={status.progress.totalBytes > 0 ? status.progress.percent : undefined} aria-label="Update progress" aria-valuetext={updateProgressText(status.progress)} />
      <span aria-hidden="true">{updateProgressText(status.progress)}</span></div>}
    <div className="button-row">
      <button type="button" disabled={disabled || busy || owned || !status?.enabled} aria-label="Check for updates now"
        onClick={() => void run(async () => { setReview(null); await sdk.application.updates.check(); await refresh(); })}>Check for updates</button>
      {operation && ["checking", "downloading"].includes(operation.status) && <button type="button" disabled={busy} aria-label="Cancel original update"
        onClick={() => void run(async () => { await sdk.application.updates.cancel(operation.id); await refresh(); })}>Cancel</button>}
      {ready && status?.installable && !review && <button type="button" className="primary" disabled={disabled || busy} aria-label="Install update"
        onClick={() => void run(async () => {
          const newest = await newestUpdate(sdk, operation.release!.manifest.version); setStatus(newest.status);
          if (newest.kind === "install") setReview((await sdk.application.updates.installPreview(newest.id)).review);
        })}>Install update</button>}
    </div>
    {status && !status.enabled && <p className="fine-print">Update checks are off for this build.</p>}
    {status?.manual && !owned && <ManualUpdateDetails manual={status.manual} />}
    {ready && !status?.installable && !status?.manual && <SettingsHelp label="About source-runtime update limits" target={<p className="fine-print">Installing updates requires Moguri's packaged app.</p>}>This development build can check for and download updates, but it can't install them.</SettingsHelp>}
    {review && <section aria-label="Update ready to install">
      <dl className="facts"><dt>New version</dt><dd>{review.version}</dd><dt>Install location</dt><dd className="path">{review.destination}</dd>
        <dt>Backup of current app</dt><dd className="path">{review.backup}</dd><dt>Current app SHA-512</dt><dd className="path">{review.oldBundleSha512}</dd><dt>New app SHA-512</dt><dd className="path">{review.bundleSha512}</dd></dl>
      <Alert as="p" tone="warning" className="settings-warning">Restarting installs Moguri {review.version}, stops running work in every profile and reopens Moguri. Your terminals stay open, and the current app is kept as a backup.</Alert>
      <div className="button-row"><button type="button" className="primary" disabled={disabled || busy} aria-label="Restart to install verified update"
        onClick={() => void run(async () => { await prepareMaintenance(); await window.moguri.installUpdate(review.id, review.digest); })}>Restart to install</button>
        <button type="button" disabled={busy} aria-label="Cancel install review" onClick={() => setReview(null)}>Cancel</button></div>
    </section>}
    {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}
  </div>;
}
