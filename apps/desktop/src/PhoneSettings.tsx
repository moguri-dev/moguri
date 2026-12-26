import { host, hostIs } from "./host.ts";
import { useCallback, useEffect, useState } from "react";
import type { MoguriSdk, PhoneGatewayStatus } from "@moguri-dev/sdk";
import { Alert } from "./Alert.tsx";
import { CopyButton } from "./CopyButton.tsx";
import { IntegrationTitle } from "./IntegrationLogo.tsx";
import { SettingsHelp, SettingsInput } from "./SettingsFields.tsx";
import { dayTime } from "./times.tsx";

const LOGIN = /^[^\s@]+@[^\s@]+$/;
const POLL_MS = 5000;

/** Reads the root-owned gateway status (D86). Pairing and phone self-unpairing happen outside this window, so it re-reads while shown. */
function usePhoneGateway(sdk: MoguriSdk) {
  const [status, setStatus] = useState<PhoneGatewayStatus | null>(null), [readError, setReadError] = useState("");
  const refresh = useCallback(async () => {
    try { setStatus((await sdk.application.phone.status()).gateway); setReadError(""); }
    catch (error) { setReadError(error instanceof Error ? error.message : "The phone gateway status couldn't be read."); }
  }, [sdk]);
  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), POLL_MS);
    return () => clearInterval(timer);
  }, [refresh]);
  return { status, readError, refresh };
}

/** Settings / Integrations / Phone: the phone gateway over Tailscale Serve (D86). Switch and list changes save immediately; the port needs Save. */
export function PhoneSettings({ sdk }: { sdk: MoguriSdk }) {
  const { status, readError, refresh } = usePhoneGateway(sdk);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [login, setLogin] = useState(""), [port, setPort] = useState<string | null>(null);
  const [pairing, setPairing] = useState<{ code: string; expiresAt: string } | null>(null), [confirmRevoke, setConfirmRevoke] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!pairing) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [pairing]);
  const run = async (action: () => Promise<unknown>, failure: string) => {
    setBusy(true); setError("");
    try { await action(); } catch (caught) { setError(caught instanceof Error ? caught.message : failure); }
    finally { setBusy(false); await refresh(); }
  };
  if (!status) return <section aria-label="Phone"><h2><IntegrationTitle id="phone">Phone</IntegrationTitle></h2>
    <p className="fine-print" role="status">{readError || "Reading the phone gateway..."}</p></section>;
  const { settings } = status, devices = status.devices.filter((device) => !device.revokedAt), unpaired = status.devices.length - devices.length;
  const configure = (changes: Parameters<MoguriSdk["application"]["phone"]["configure"]>[0]) =>
    run(() => sdk.application.phone.configure(changes, status.revision), "The phone gateway settings couldn't be saved. Nothing was changed.");
  const addLogin = () => {
    const value = login.trim();
    if (!LOGIN.test(value) || settings.allowedLogins.includes(value)) return;
    void configure({ allowedLogins: [...settings.allowedLogins, value] }).then(() => setLogin(""));
  };
  const portValue = port ?? String(settings.port), portNumber = Number(portValue);
  const portValid = /^\d{4,5}$/.test(portValue) && portNumber >= 1024 && portNumber <= 65_535;
  const remaining = pairing ? Math.max(0, Math.round((Date.parse(pairing.expiresAt) - now) / 1000)) : 0;
  const state = !settings.enabled ? "Off. Phones can't reach Moguri." : status.listening ? `On, listening on 127.0.0.1:${status.listening.port} for your tailnet.` :
    "On, but not listening.";
  return <section aria-label="Phone">
    <SettingsHelp label="More about this setting" target={<h2><IntegrationTitle id="phone">Phone</IntegrationTitle></h2>}>Steer chats from your phone through
      Tailscale Serve. A paired phone can read chats, send, steer or queue prompts, stop work and answer questions or one-off approvals. It can archive, restore,
      continue or, after confirming, delete a chat. It can also show a chat's
      changes, files, plan, pull request, GitHub items, side chat and tour, and review, push a new branch or merge after the same confirmations. Terminals and
      notifications are separate switches below, both off until you turn them on. It can't change
      settings, permissions, credentials, autonomy or Envs, and it only reaches Moguri while {host.thisComputer} is awake and on your tailnet.</SettingsHelp>
    <label className="check-setting"><SettingsInput type="checkbox" aria-label="Let paired phones reach Moguri" checked={settings.enabled}
      disabled={busy || !settings.allowedLogins.length && !settings.enabled} onChange={(event) => void configure({ enabled: event.target.checked })} />Let paired phones reach Moguri</label>
    <p className="fine-print" role="status">{state}</p>
    <label className="check-setting"><SettingsInput type="checkbox" aria-label="Let paired phones use session terminals" checked={settings.terminals === true}
      disabled={busy} onChange={(event) => void configure({ terminals: event.target.checked })} />Let paired phones use session terminals</label>
    <p className="fine-print">A paired phone can open a terminal in a session's folder, run commands there as you and read their output, with no approval step.
      It can also read the commands an agent ran. Turn this on only for phones you trust like your keyboard.</p>
    <label className="check-setting"><SettingsInput type="checkbox" aria-label="Notify paired phones" checked={settings.notifications === true}
      disabled={busy} onChange={(event) => void configure({ notifications: event.target.checked })} />Notify paired phones</label>
    <p className="fine-print">When a session needs input, finishes, fails or is stopped, and for CI and automation results. The session name and the
      start of the response are included only while message previews are on under Notifications, and never on a lock
      screen that hides sensitive content. Each phone also turns notifications on for itself; browsers receive them through their vendor's push service,
      the Android app through its own connection.</p>
    {status.diagnostic && <Alert as="p" tone="warning" className="settings-warning">{status.diagnostic}</Alert>}
    {!settings.allowedLogins.length && <p className="fine-print">Add your Tailscale login first. Only these logins can pair or use a phone.</p>}

    <h3>Allowed Tailscale logins</h3>
    {settings.allowedLogins.length > 0 && <ul className="setting-list" aria-label="Allowed Tailscale logins">{settings.allowedLogins.map((entry) =>
      <li key={entry}><span>{entry}</span><button type="button" disabled={busy || settings.enabled && settings.allowedLogins.length === 1}
        title={settings.enabled && settings.allowedLogins.length === 1 ? "Turn the gateway off before removing the last login" : undefined}
        onClick={() => void configure({ allowedLogins: settings.allowedLogins.filter((value) => value !== entry) })}>Remove</button></li>)}</ul>}
    <form className="button-row" onSubmit={(event) => { event.preventDefault(); addLogin(); }}>
      <SettingsInput aria-label="Tailscale login to allow" placeholder="you@example.com" value={login} onChange={(event) => setLogin(event.target.value)} />
      <button type="submit" disabled={busy || !LOGIN.test(login.trim()) || settings.allowedLogins.includes(login.trim())}>Add</button>
    </form>
    <p className="fine-print">Use the login Tailscale shows for your account, for example in {hostIs === "windows" ? "the menu of its notification-area icon" : "the Tailscale menu"} or with <code>tailscale status</code>.</p>

    <h3>Expose it on your tailnet</h3>
    <p className="fine-print">Run this once in {host.terminal}. Moguri never runs it for you and never uses Funnel, so the gateway stays private to your tailnet.</p>
    <div className="button-row"><code className="setting-command">{status.serveCommand}</code><CopyButton label="Copy command" text={status.serveCommand} /></div>
    <label className="setting-field">Local port<SettingsInput aria-label="Phone gateway port" inputMode="numeric" value={portValue} onChange={(event) => setPort(event.target.value)} /></label>
    <div className="button-row"><button type="button" disabled={busy || !portValid || portNumber === settings.port}
      onClick={() => void configure({ port: portNumber }).then(() => setPort(null))}>Save</button></div>
    {!portValid && <p className="fine-print">Use a port from 1024 to 65535.</p>}

    <h3>Paired phones</h3>
    <div className="button-row"><button type="button" className="primary" disabled={busy || !settings.enabled}
      onClick={() => void run(async () => setPairing(await sdk.application.phone.pair()), "No pairing code was created.")}>Pair a phone</button></div>
    {pairing && remaining > 0 && <div className="phone-pairing" role="status" aria-live="polite">
      <p>On your phone, open {host.yourComputer}'s tailnet address (from <code>tailscale serve status</code>) and type:</p>
      <p className="phone-pairing-code" aria-label={`Pairing code ${pairing.code.split("").join(" ")}`}>{pairing.code}</p>
      <p className="fine-print">Works once. Expires in {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, "0")}.</p>
    </div>}
    {pairing && remaining === 0 && <p className="fine-print">That code expired. Pair again for a new one.</p>}
    {devices.length ? <ul className="setting-list" aria-label="Paired phones">{devices.map((device) =>
      <li key={device.id}><span><strong>{device.name}</strong> <span className="fine-print">{device.login}, paired {dayTime(device.pairedAt)}</span></span>
        {confirmRevoke === device.id ? <span className="button-row">
          <button type="button" className="danger" disabled={busy} onClick={() => void run(() => sdk.application.phone.revoke(device.id), "The phone wasn't unpaired.").then(() => setConfirmRevoke(null))}>Unpair now</button>
          <button type="button" disabled={busy} onClick={() => setConfirmRevoke(null)}>Cancel</button></span> :
          <button type="button" disabled={busy} onClick={() => setConfirmRevoke(device.id)}>Unpair</button>}</li>)}</ul> :
      <p className="fine-print">No phones paired with this profile.</p>}
    {unpaired > 0 && <p className="fine-print">{unpaired} unpaired {unpaired === 1 ? "phone" : "phones"} kept in history.</p>}
    {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}
    {readError && <Alert as="p" tone="warning" className="settings-warning">{readError}</Alert>}
  </section>;
}
