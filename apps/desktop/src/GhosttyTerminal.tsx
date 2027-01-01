import { useEffect, useRef, useState } from "react";
import { FitAddon, Ghostty, Terminal } from "ghostty-web";
import wasmUrl from "ghostty-web/ghostty-vt.wasm?url";
import { envLabel, shortcutMatches, type MoguriSdk, type RemoteReadiness, type Session, type Snapshot, type TerminalOwner } from "@moguri-dev/sdk";
import { Icon } from "./Icon.tsx";
import { CopyButton } from "./CopyButton.tsx";
import { Tooltip } from "./Tooltip.tsx";
import { Alert } from "./Alert.tsx";
import { MAX_COMMAND_CONSOLES, consoleOrder, terminalKeystrokes, type TerminalCommand } from "./run-command.ts";

let ghostty: Promise<Ghostty> | undefined;
/**
 * ghostty-web 0.4.0 reuses freed WASM heap pages for a new or reset emulator without zeroing them, so rows that only
 * partly receive output show glyphs left by an earlier emulator. Erase the display and scrollback before any output.
 */
const ERASE_STALE_CELLS = "\x1b[2J\x1b[3J\x1b[H";
function openEmulator(terminal: Terminal, host: HTMLElement): void { terminal.open(host); terminal.write(ERASE_STALE_CELLS); }
function resetEmulator(terminal: Terminal): void { terminal.reset(); terminal.write(ERASE_STALE_CELLS); }
/** Read-only output has no input position, so it shows no cursor. Emulator reset restores the cursor. */
const HIDE_CURSOR = "\x1b[?25l";
/** Backoff for console recovery: reads after a failure, and automatic owner reconciles of an unconfirmed console. */
const TERMINAL_RECOVERY_DELAYS = [250, 500, 1000, 2000, 5000];
function observeTerminalFit(terminal: Terminal, container: HTMLElement): () => void {
  const fit = new FitAddon(); terminal.loadAddon(fit);
  let disposed = false, timer: ReturnType<typeof setTimeout> | undefined;
  // Ghostty drops observer notifications during its 50 ms fit guard.
  const schedule = () => {
    if (disposed) return;
    clearTimeout(timer); timer = setTimeout(() => { if (!disposed) fit.fit(); }, 100);
  };
  const observer = new ResizeObserver(schedule);
  observer.observe(container); schedule();
  return () => { disposed = true; clearTimeout(timer); observer.disconnect(); };
}
/**
 * The pane's real size in cells, measured with a throwaway hidden emulator using the same font, so a new shell starts at
 * the width it is shown at. Starting at a default 80x24 and resizing afterwards makes zsh print its partial-line `%`
 * marker and a second prompt drawn for the wrong width.
 */
async function measureTerminalSize(container: HTMLElement | null): Promise<{ cols: number; rows: number }> {
  const fallback = { cols: 80, rows: 24 };
  if (!container || !container.clientWidth || !container.clientHeight) return fallback;
  const probe = document.createElement("div"), style = getComputedStyle(container);
  probe.className = container.className; probe.setAttribute("aria-hidden", "true");
  Object.assign(probe.style, { position: "absolute", visibility: "hidden", pointerEvents: "none", left: "0", top: "0",
    width: `${container.clientWidth}px`, height: `${container.clientHeight}px`, padding: style.padding, boxSizing: "border-box" });
  document.body.append(probe);
  let measuring: Terminal | undefined;
  try {
    ghostty ??= Ghostty.load(wasmUrl);
    measuring = new Terminal({ ghostty: await ghostty, cols: 80, rows: 24, fontSize: 12, scrollback: 0, disableStdin: true });
    measuring.open(probe);
    const fit = new FitAddon(); measuring.loadAddon(fit);
    const size = fit.proposeDimensions();
    return size ? { cols: Math.min(500, Math.max(10, size.cols)), rows: Math.min(200, Math.max(2, size.rows)) } : fallback;
  } catch { return fallback; }
  finally { measuring?.dispose(); probe.remove(); }
}
export function GhosttyOutput({ text, active, scope }: { text: string; active: boolean; scope: string }) {
  const host = useRef<HTMLDivElement>(null), emulator = useRef<Terminal | null>(null), latest = useRef(text);
  const [error, setError] = useState("");
  latest.current = text;
  useEffect(() => {
    if (!active || !host.current) return;
    const container = host.current;
    // Leave Tab to browser focus navigation, not Ghostty's keyboard capture.
    const tab = (event: KeyboardEvent) => { if (event.key === "Tab") event.stopImmediatePropagation(); };
    container.addEventListener("keydown", tab, true);
    let disposed = false, current: Terminal | undefined, stopFit = () => {};
    setError("");
    void (async () => {
      try {
        ghostty ??= Ghostty.load(wasmUrl);
        const runtime = await ghostty;
        if (disposed || !host.current) return;
        current = new Terminal({ ghostty: runtime, cols: 120, rows: 30, fontSize: 12, scrollback: 1500, disableStdin: true, convertEol: true,
          theme: { background: "#0e0e10", foreground: "#ececef", cursor: "#a8d7bc" } });
        openEmulator(current, host.current); current.write(HIDE_CURSOR); emulator.current = current;
        host.current.setAttribute("aria-label", "Agent terminal output");
        host.current.setAttribute("aria-readonly", "true");
        host.current.contentEditable = "false";
        current.textarea?.setAttribute("aria-label", "Read-only Agent output");
        current.textarea?.setAttribute("readonly", "");
        current.attachCustomKeyEventHandler(() => true);
        stopFit = observeTerminalFit(current, host.current);
        if (latest.current) current.write(latest.current);
      } catch (error) { if (!disposed) setError(error instanceof Error ? error.message : "Ghostty could not render the retained Agent output."); }
    })();
    return () => { disposed = true; stopFit(); container.removeEventListener("keydown", tab, true); current?.dispose(); emulator.current = null; };
  }, [active, scope]);
  useEffect(() => {
    const current = emulator.current;
    if (!current) return;
    resetEmulator(current); current.write(HIDE_CURSOR); if (text) current.write(text);
  }, [text]);
  return <>{error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}<div ref={host} className="ghostty-host agent-ghostty-host" aria-label="Agent terminal output" aria-readonly="true" />
    <pre className="sr-only" aria-label="Agent command transcript" aria-live="off">{text}</pre></>;
}
export function GhosttyTerminal({ sdk, session, snapshot, active, visible = active, autoStart = false, onAutoStartHandled, requestedRoot, selected, onSelect, command = null, onCommandHandled }: {
  sdk: MoguriSdk; session: Session; snapshot: Snapshot; active: boolean; visible?: boolean; autoStart?: boolean; onAutoStartHandled?: () => void; requestedRoot?: string;
  /** Typed into the selected running console once it accepts input, then reported handled. Never queued across consoles or replayed. */
  selected: string | null; onSelect: (id: string) => void;
  command?: TerminalCommand | null; onCommandHandled?: (id: string) => void;
}) {
  const env = session.controls.env;
  const terminals = snapshot.terminals.filter((terminal) => terminal.sessionId === session.id && terminal.status !== "closed" &&
    (!session.repositories || terminal.binding?.root === requestedRoot));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [viewEpoch, setViewEpoch] = useState(0);
  const [remoteState, setRemoteState] = useState<RemoteReadiness | null>(null);
  const autoOpened = useRef(false);
  const [defaultRoot, setDefaultRoot] = useState("");
  const terminal = terminals.find((terminal) => terminal.id === selected) ?? terminals.findLast((terminal) => terminal.status === "running") ?? terminals.at(-1);
  const target = snapshot.settings.values.remote;
  const matchingPeer = (owner: TerminalOwner | undefined) => Boolean(owner?.remote && target && owner.remote.target.host === target.host &&
    owner.remote.target.port === target.port && owner.remote.target.user === target.user && owner.remote.target.hostKey === target.hostKey);
  const scopedOwners = snapshot.terminalOwners.filter((owner) => owner.status !== "acknowledged" && owner.cleanup !== "removed" &&
    (env === "Remote" ? matchingPeer(owner) : env === "Local" && !owner.remote));
  const profileOwner = scopedOwners.at(-1);
  const owner = snapshot.terminalOwners.find((owner) => owner.id === terminal?.ownerId) ?? profileOwner;
  const connected = sdk.getState().status === "connected";
  const configuration = snapshot.projectConfigurations.find((configuration) => configuration.projectId === session?.projectId);
  const localRoot = session?.workspaceId ? snapshot.managedWorkspaces.find((workspace) => workspace.id === session.workspaceId)?.path :
    snapshot.projects.find((project) => project.id === session?.projectId)?.path;
  const sameRoot = terminal?.binding && terminal.binding.profileId === sdk.profileId && terminal.binding.sessionId === (session?.id ?? null) &&
    terminal.binding.projectId === (session?.projectId ?? null) && (terminal.env === "Remote" ? matchingPeer(owner) && session?.workspaceId === null &&
    terminal.binding.env === "Remote" && terminal.binding.peerDigest === owner?.remote?.peerDigest && terminal.binding.root === configuration?.values.remotePath :
    terminal.env === "Local" && terminal.binding.env === "Local" && (session.repositories ? terminal.binding.root === requestedRoot : !session?.projectId || terminal.binding.root === localRoot));
  const canInput = connected && terminal?.status === "running" && session?.status !== "archived" && sameRoot &&
    terminal.env === env && snapshot.policy.allowedEnvs.includes(terminal.env);
  const canControl = connected && terminal?.ownerId && !["closed", "failed", "acknowledged"].includes(terminal.status);
  const canOpen = connected && ["Local", "Remote"].includes(env) && snapshot.policy.allowedEnvs.includes(env) &&
    snapshot.capabilities.some((capability) => capability.env === env && capability.ready) &&
    (session?.projectId || env === "Local" && Boolean(session.repositories ? requestedRoot : defaultRoot)) &&
    (env !== "Remote" || Boolean(remoteState?.terminalBuild) && session?.workspaceId === null) &&
    !snapshot.terminalOwners.some((owner) => owner.status === "stopped" && owner.cleanup !== "removed") &&
    session?.status !== "archived" && scopedOwners.length <= 1 && (!profileOwner || profileOwner.status === "running");
  // Only an ended console (or none) leaves the area empty; an unconfirmed one still needs inspection first.
  const opensOnClick = Boolean(canOpen) && !busy && (!terminal || ["closed", "failed", "acknowledged"].includes(terminal.status));
  const needsProbe = env === "Remote" && connected && (!remoteState?.ready || !remoteState.terminalBuild);
  const host = useRef<HTMLDivElement>(null);
  const emulator = useRef<Terminal | null>(null);
  const actionPending = useRef(false);
  const copyShortcut = useRef(snapshot.settings.values.shortcuts?.terminalCopy ?? "Primary+Shift+KeyC");
  copyShortcut.current = snapshot.settings.values.shortcuts?.terminalCopy ?? "Primary+Shift+KeyC";
  const run = async (operation: () => Promise<unknown>) => {
    if (actionPending.current) return false;
    actionPending.current = true; setBusy(true); setError("");
    try { await operation(); return true; }
    catch (error) { setError(error instanceof Error ? error.message : "Terminal operation failed. No input was replayed."); return false; }
    finally { actionPending.current = false; setBusy(false); }
  };
  const openTerminal = () => {
    if (actionPending.current) return;
    autoOpened.current = true; onAutoStartHandled?.();
    let opened: string | null = null;
    return run(async () => {
      const { cols, rows } = await measureTerminalSize(host.current);
      const result = await sdk.terminal.open(session.id, cols, rows, undefined, session.repositories ? requestedRoot : session.projectId ? undefined : defaultRoot);
      opened = result.id!; onSelect(opened);
    }).then(() => opened);
  };
  useEffect(() => {
    if (!visible) { autoOpened.current = false; return; }
    if (!active || !autoStart || autoOpened.current || busy || actionPending.current) return;
    const existing = terminals.some((terminal) => !["closed", "failed", "acknowledged"].includes(terminal.status));
    if (!existing && !canOpen) return;
    if (existing) { autoOpened.current = true; onAutoStartHandled?.(); }
    else void openTerminal();
  }, [visible, active, autoStart, canOpen, busy, session?.id, env, terminals, onAutoStartHandled]);
  useEffect(() => {
    let current = true;
    if (connected && active && env === "Local" && !session?.projectId && !session.repositories) void sdk.terminal.defaultRoot().then((value) => { if (current) setDefaultRoot(value.root); })
      .catch((error: unknown) => { if (current) setError(error instanceof Error ? error.message : "The explicit Local console root is unavailable. No previous project root was reused."); });
    return () => { current = false; };
  }, [sdk, connected, active, env, session?.projectId, session.repositories]);
  useEffect(() => {
    let current = true; setRemoteState(null);
    if (env === "Remote" && connected && active) void sdk.remote.status().then((result) => { if (current) setRemoteState(result.remote); })
      .catch((error: unknown) => { if (current) setError(error instanceof Error ? error.message : "Remote console build status is unavailable. No Local fallback."); });
    return () => { current = false; };
  }, [sdk, env, connected, active, snapshot.settings.revision, snapshot.capabilities.find((capability) => capability.env === "Remote")?.ready]);
  // A Run request is typed through the attached console's own serialized, abortable input queue. It is consumed before
  // being typed, so a remount can never type it twice, and it is discarded when the chat's environment changes or the
  // console it asked for cannot start.
  const typeInput = useRef<((data: string) => boolean) | null>(null);
  const [inputReady, setInputReady] = useState(false);
  const commandOpened = useRef<string | null>(null);
  // The console each command was given: a program running in the selected one (a dev server, a prompt) must not receive the line.
  const [commandConsole, setCommandConsole] = useState<{ command: string; terminal: string } | null>(null);
  const placing = useRef<string | null>(null);
  const usable = terminals.filter((entry) => entry.status === "running" && entry.env === env);
  useEffect(() => {
    if (!command) return;
    if (command.env !== env) { onCommandHandled?.(command.id); return; }
    const opens = () => {
      if (commandOpened.current === command.id) return;
      const opening = openTerminal();
      if (!opening) return;
      commandOpened.current = command.id;
      void opening.then((opened) => {
        if (opened) setCommandConsole({ command: command.id, terminal: opened }); else onCommandHandled?.(command.id);
      });
    };
    if (commandConsole?.command === command.id && commandConsole.terminal === terminal?.id && inputReady && canInput && typeInput.current) {
      onCommandHandled?.(command.id);
      if (!typeInput.current(terminalKeystrokes(command.text))) setError("The console stopped accepting input; the command was not run.");
      return;
    }
    if (commandConsole?.command === command.id || placing.current === command.id || busy) return;
    if (!usable.length) { if (opensOnClick) opens(); return; }
    placing.current = command.id;
    void sdk.terminal.idle(consoleOrder(usable.map((entry) => entry.id), terminal?.id)).then((free) => {
      if (placing.current !== command.id) return;
      if (free) { onSelect(free); setCommandConsole({ command: command.id, terminal: free }); return; }
      if (canOpen && usable.length < MAX_COMMAND_CONSOLES) { opens(); return; }
      setError(usable.length >= MAX_COMMAND_CONSOLES ? `All ${usable.length} consoles of this chat are busy. Stop one, then run the command again.` : "The console is busy and another one cannot be opened here. The command was not run.");
      onCommandHandled?.(command.id);
    }, (cause: unknown) => {
      if (placing.current !== command.id) return;
      setError(cause instanceof Error ? cause.message : "Moguri could not tell whether the console is free. The command was not run.");
      onCommandHandled?.(command.id);
    });
  }, [command?.id, env, inputReady, canInput, terminal?.id, terminal?.status, opensOnClick, busy, commandConsole, usable.length]);
  // A lost control channel (sleep, a slow broker reply) marks a still-running shell unconfirmed. Reconcile the same owner,
  // exactly like the Reconnect button, a few times before leaving it for manual inspection.
  const autoReconciles = useRef(new Map<string, number>());
  // Outlives a new attachment: reconnecting can replace it before a read succeeds, and that read still has to clear the message.
  const recovering = useRef(false);
  const ownerOpen = Boolean(owner && !["stopped", "acknowledged"].includes(owner.status));
  useEffect(() => {
    if (!terminal) return;
    if (terminal.status === "running") { autoReconciles.current.delete(terminal.id); return; }
    if (!connected || !active || terminal.status !== "unconfirmed" || !terminal.ownerId || !ownerOpen) return;
    const attempt = autoReconciles.current.get(terminal.id) ?? 0;
    if (attempt >= TERMINAL_RECOVERY_DELAYS.length) return;
    const timer = setTimeout(() => {
      autoReconciles.current.set(terminal.id, attempt + 1);
      void sdk.terminal.reconcile(terminal.id).then(() => setViewEpoch((epoch) => epoch + 1))
        .catch((error: unknown) => console.warn("Automatic terminal owner reconnect failed.", error));
    }, TERMINAL_RECOVERY_DELAYS[attempt]);
    return () => clearTimeout(timer);
  }, [terminal?.id, terminal?.status, terminal?.ownerId, connected, active, ownerOpen, sdk]);
  useEffect(() => {
    if (!terminal || !host.current || !connected || !active) return;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let current: Terminal | undefined, stopFit = () => {};
    let cursor = 0;
    let input = Promise.resolve();
    let inputAbort = new AbortController();
    let failures = 0, round = 0;
    const stdinDisabled = (disabled: boolean) => { if (!disposed && current) { current.options.disableStdin = disabled; host.current?.setAttribute("aria-disabled", String(disabled)); setInputReady(!disabled); } };
    const stopInput = () => { inputAbort.abort(); stdinDisabled(true); };
    // A failed read or input drops queued keystrokes (never replayed) and keeps polling the same owner, so a transient
    // disconnection heals on its own instead of leaving a dead console until the user clicks Reconnect.
    const recover = (error: unknown, fallback: string) => {
      stopInput();
      inputAbort = new AbortController(); input = Promise.resolve();
      if (disposed) return;
      recovering.current = true; round++;
      setError(`${error instanceof Error ? error.message : fallback} Reconnecting automatically; input typed meanwhile was discarded, never replayed.`);
      const attempt = failures++;
      if (attempt === 1 && terminal.ownerId) void sdk.terminal.reconcile(terminal.id).catch((reason: unknown) => console.warn("Terminal owner reconnect failed; retrying reads.", reason));
      clearTimeout(timer);
      timer = setTimeout(() => void read(), TERMINAL_RECOVERY_DELAYS[Math.min(attempt, TERMINAL_RECOVERY_DELAYS.length - 1)]);
    };
    const read = async () => {
      if (disposed || !current) return;
      const started = round;
      try {
        const result = await sdk.terminal.read(terminal.id, cursor);
        // A read from before the last failure gives way to the recovery read, which starts at the same cursor.
        if (disposed || started !== round) return;
        failures = 0;
        if (recovering.current) { recovering.current = false; setError(""); }
        if (cursor < result.baseOffset) { resetEmulator(current); setError("Older output exceeded the bounded in-memory buffer. The view starts at its retained tail."); }
        if (result.data.length) current.write(result.data);
        cursor = result.nextOffset;
        stdinDisabled(!canInput || result.terminal.status !== "running");
        if (result.terminal.status === "running" || result.data.length) timer = setTimeout(() => void read(), result.data.length === 65536 ? 0 : 120);
      } catch (error) {
        if (!disposed && started === round) recover(error, "Terminal disconnected.");
      }
    };
    void (async () => {
      try {
        ghostty ??= Ghostty.load(wasmUrl);
        const runtime = await ghostty;
        if (disposed || !host.current) return;
        current = new Terminal({ ghostty: runtime, cols: terminal.cols, rows: terminal.rows, fontSize: 12, scrollback: 1500,
          disableStdin: !canInput, theme: { background: "#0e0e10", foreground: "#ececef", cursor: "#a8d7bc" } });
        openEmulator(current, host.current); emulator.current = current;
        host.current.setAttribute("aria-label", "Ghostty terminal");
        current.textarea?.setAttribute("aria-label", "Terminal input");
        const type = (data: string) => {
          const { signal } = inputAbort;
          if (signal.aborted || disposed || recovering.current || current?.options.disableStdin) return false;
          input = input.then(() => { signal.throwIfAborted(); return sdk.terminal.input(terminal.id, data, signal); }).catch((error: unknown) => {
            if (!signal.aborted && !disposed) recover(error, "Terminal input was not acknowledged.");
          });
          return true;
        };
        current.onData((data) => void type(data));
        typeInput.current = type;
        current.onResize(({ cols, rows }) => {
          if (!disposed && !current?.options.disableStdin) void sdk.terminal.resize(terminal.id, Math.min(500, Math.max(10, cols)), Math.min(200, Math.max(2, rows))).catch((error: unknown) => { if (!disposed) setError(error instanceof Error ? error.message : "Terminal resize failed."); });
        });
        current.attachCustomKeyEventHandler((event) => {
          if (shortcutMatches(event, copyShortcut.current) && current?.hasSelection()) { void run(() => window.moguri.copyText(current!.getSelection())); return true; }
          return false;
        });
        stopFit = observeTerminalFit(current, host.current); void read();
      } catch (error) { if (!disposed) setError(error instanceof Error ? error.message : "Ghostty could not initialize. Rebuild its bundled WASM asset."); }
    })();
    return () => { stopInput(); disposed = true; typeInput.current = null; setInputReady(false); stopFit(); clearTimeout(timer); current?.dispose(); emulator.current = null; };
  }, [terminal?.id, terminal?.attachmentId, terminal?.status, connected, canInput, viewEpoch, active, sdk]);
  return <section className="ghostty-panel" aria-label="Embedded Ghostty terminal">
    <header className="terminal-tabs"><select aria-label="Selected terminal" value={terminal?.id ?? ""} onChange={(event) => onSelect(event.target.value)}>{terminals.map((terminal, index) => <option key={terminal.id} value={terminal.id}>{terminal.title} {index + 1} / {terminal.status}</option>)}{!terminals.length && <option value="">No terminal</option>}</select>
      <Tooltip content="New terminal in this chat"><button className="icon-button" aria-label="New terminal" disabled={busy || !canOpen} onClick={() => void openTerminal()}><Icon name="Plus" /></button></Tooltip>
      <CopyButton label="Copy terminal selection" disabled={busy || !terminal} source={`${session.id}:${terminal?.id}`} text={() => emulator.current?.getSelection() ?? ""} />
      <Tooltip content="Reconnect the existing owner; no shell or input replay"><button className="icon-button" aria-label="Reconnect existing terminal" disabled={busy || !canControl} onClick={() => void run(async () => { await sdk.terminal.reconcile(terminal!.id); setViewEpoch((epoch) => epoch + 1); })}><Icon name="Link" /></button></Tooltip>
      <Tooltip content="Stop this terminal"><button className="icon-button" aria-label="Close terminal" disabled={busy || !canControl} onClick={() => void run(() => sdk.terminal.close(terminal!.id))}><Icon name="Close" /></button></Tooltip>
    </header>
    {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}
    {terminal?.env === "Remote" && owner?.remote && <p className="terminal-host-boundary"><strong>Remote SSH console</strong><br />
      {owner.remote.target.user}@{owner.remote.target.host}:{owner.remote.target.port}<br /><code>{terminal.binding?.root}</code></p>}
    {!connected && <Alert as="p" className="inline-error" role="status">Control plane disconnected. Queued input was discarded; no shell will be opened automatically.</Alert>}
    {/* With no console, the empty area is a large pointer target for the same action as +; keyboard users keep the + button. */}
    <div ref={host} className="ghostty-host" aria-disabled="true" data-opens-terminal={opensOnClick || undefined}
      onClick={() => { if (opensOnClick) void openTerminal(); }} />
    {!terminal && <p className="fine-print" role="status">{busy ? "Starting terminal..." : canOpen ? autoStart && !autoOpened.current ? "Opening the selected terminal root..." : "No running console. Click the terminal area or use + to open one; restoring a pane never replays a launch." : env === "Sandbox" ? "Interactive user consoles are not qualified for Sandbox. The Agent tab shows approved command output; no Local shell was substituted." : profileOwner?.diagnostic ?? "Terminal unavailable under the current environment, project or owner policy. No alternate root was used."}</p>}
    {!session.projectId && !session.repositories && env === "Local" && defaultRoot && <p className="terminal-boundary">This chat's user console starts in <code>{defaultRoot}</code>. This does not give any chat or model workspace access.</p>}
    {needsProbe && <><p className="fine-print">{terminal ? "Existing input stays on its authenticated original owner. Probe the configured SSH worker before opening another Remote console." : remoteState?.terminalDiagnostic ?? "Probe the explicitly configured SSH target and mapped project before a new Remote console. No Local shell is substituted."}</p>
      <button disabled={busy || !target || session?.status === "archived"} onClick={() => void run(async () => { await sdk.remote.probe(); setRemoteState((await sdk.remote.status()).remote); })}>Probe SSH target</button></>}
    {connected && terminal?.status === "running" && !canInput && <p className="fine-print">Read-only view: this is still the captured {terminal.env ?? "unconfirmed"} console. The current session environment, project mapping or policy does not allow new input.</p>}
    {terminal?.diagnostic && <p className="fine-print">{terminal.diagnostic}</p>}
    {terminal?.status === "unconfirmed" && <button disabled={busy || !connected} onClick={() => void run(() => sdk.terminal.acknowledge(terminal.id, true))}>I inspected its processes</button>}
    {owner && <details className="terminal-owner"><summary>Shared {owner.remote ? "Remote" : "Local"} owner / {owner.status}</summary>
      <p><code>{owner.id}</code><br />Broker PID {owner.pid ?? "unobserved"} / private resources {owner.cleanup}</p>
      {terminal?.binding && <p>Actual {envLabel(terminal.binding.env)} console root: <code>{terminal.binding.root}</code></p>}
      {owner.remote && <p>Captured SSH host: <code>{owner.remote.target.user}@{owner.remote.target.host}:{owner.remote.target.port}</code><br />Pinned public key: <code>{owner.remote.target.hostKey}</code></p>}
      {owner.diagnostic && <p>{owner.diagnostic}</p>}
      {!["stopped", "acknowledged"].includes(owner.status) && <button disabled={busy || !connected} onClick={() => void run(async () => { await sdk.terminal.reconcileOwner(owner.id); setViewEpoch((epoch) => epoch + 1); })}>Inspect existing owner</button>}
      {owner.status === "unconfirmed" && <button disabled={busy || !connected} onClick={() => void run(() => sdk.terminal.acknowledgeOwner(owner.id, true))}>I inspected this owner</button>}
    </details>}
    <p className="terminal-boundary">{!terminal && env === "Sandbox" ? "Sandbox user console unavailable." : terminal?.env === "Remote" || !terminal && env === "Remote" ? "Remote user console on its captured SSH host, not SendBox isolation." : "Local user console."} Output is volatile, never agent context. Close this panel to detach; service restart reattaches, service stop closes owned groups. Input is never replayed.</p>
  </section>;
}
