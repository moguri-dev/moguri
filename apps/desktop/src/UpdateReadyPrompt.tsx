import { useEffect, useRef, useState } from "react";
import type { ManualUpdate, MoguriSdk } from "@moguri-dev/sdk";
import { Alert } from "./Alert.tsx";
import { dismissUpdate, ManualUpdateBanner, updateDismissed } from "./ManualUpdate.tsx";
import { newestUpdate } from "./newest-update.ts";

const SNOOZE_KEY = "moguri.update.snooze";
const POLL_MS = 2 * 60_000, NEWER_POLL_MS = 2_000;
interface Snooze { version: string; until: number }
export const readSnooze = (storage: Pick<Storage, "getItem"> = localStorage): Snooze | null => {
  try {
    const value: unknown = JSON.parse(storage.getItem(SNOOZE_KEY) ?? "null");
    return value && typeof value === "object" && "version" in value && "until" in value && typeof value.version === "string" && typeof value.until === "number" ? { version: value.version, until: value.until } : null;
  } catch { return null; }
};
export const snoozedFor = (version: string, now = Date.now(), snooze = readSnooze()): boolean => snooze?.version === version && now < snooze.until;
/** Tomorrow at 9:00 local time. */
export const tomorrowMorning = (now = new Date()): Date => new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 9);

/**
 * When an automatic (or manual) check has downloaded and verified an update, offer to install it and restart
 * (D85). Installing still stops running work and restarts Moguri, so it waits for the user; snoozing hides the prompt
 * for that version until a time. A newer download replaces a snoozed one and is offered again. "Restart now" first looks for a version
 * that came out since and downloads that one instead, so nobody restarts twice to catch up. When something else has to
 * install the new version (apt, an administrator), the same place shows the command instead.
 */
export function UpdateReadyPrompt({ sdk, prepareMaintenance }: { sdk: MoguriSdk; prepareMaintenance: () => Promise<void> }) {
  const [ready, setReady] = useState<{ id: string; version: string } | null>(null), [manual, setManual] = useState<ManualUpdate | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState(""), [newer, setNewer] = useState<string | null>(null);
  const notified = useRef<string | null>(null);
  useEffect(() => {
    let current = true;
    const read = async () => {
      const update = (await sdk.application.updates.status()).update, operation = update.operation, version = operation?.release?.manifest.version;
      if (!current) return;
      if (!update.progress) setNewer(null);
      setManual(update.manual && !updateDismissed(update.manual.version) ? update.manual : null);
      if (operation?.status === "ready" && version && update.installable && !snoozedFor(version)) {
        setReady({ id: operation.id, version });
        if (notified.current !== version && document.hidden) {
          notified.current = version;
          new Notification("Moguri update ready", { body: `Moguri ${version} is downloaded. Restart to install it.`, silent: true });
        }
      } else setReady(null);
    };
    const poll = () => { void read().catch(() => { /* Status is retried on the next poll; Settings > General shows the diagnostic. */ }); };
    poll();
    const timer = setInterval(poll, newer ? NEWER_POLL_MS : POLL_MS), focus = () => poll();
    window.addEventListener("focus", focus);
    return () => { current = false; clearInterval(timer); window.removeEventListener("focus", focus); };
  }, [sdk, newer]);
  if (manual) return <ManualUpdateBanner manual={manual} onDismiss={() => { dismissUpdate(manual.version); setManual(null); }} />;
  if (newer) return <section className="update-ready app-banner" aria-labelledby="update-ready-title">
    <p id="update-ready-title" role="status"><strong>Downloading Moguri {newer}.</strong> It came out after the version that was waiting, so you restart only once. This offers the restart when it is ready.</p>
  </section>;
  if (!ready) return null;
  const snooze = (until: Date) => {
    localStorage.setItem(SNOOZE_KEY, JSON.stringify({ version: ready.version, until: until.getTime() }));
    setReady(null); setError("");
  };
  const restart = async () => {
    setBusy(true); setError("");
    try {
      const newest = await newestUpdate(sdk, ready.version);
      if (newest.kind === "newer") { setReady(null); setNewer(newest.version); return; }
      const review = (await sdk.application.updates.installPreview(newest.id)).review;
      if (review.version !== ready.version) throw new Error("A different update was downloaded meanwhile. Review it in Settings > General.");
      await prepareMaintenance();
      await window.moguri.installUpdate(review.id, review.digest);
    } catch (error) {
      setError(error instanceof Error ? error.message : "The update did not install. Moguri was not restarted; review it in Settings > General.");
    } finally { setBusy(false); }
  };
  return <section className="update-ready app-banner" aria-labelledby="update-ready-title">
    <p id="update-ready-title"><strong>Moguri {ready.version} is ready.</strong> Restarting installs it, stops running work in every profile and keeps your terminals open. The current app is kept as a backup.</p>
    <div className="button-row">
      <button type="button" className="primary" disabled={busy} onClick={() => void restart()}>{busy ? "Installing…" : "Restart now"}</button>
      <button type="button" disabled={busy} onClick={() => snooze(new Date(Date.now() + 60 * 60_000))}>Snooze for 1 hour</button>
      <button type="button" disabled={busy} onClick={() => snooze(tomorrowMorning())}>Snooze until tomorrow</button>
    </div>
    {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}
  </section>;
}
