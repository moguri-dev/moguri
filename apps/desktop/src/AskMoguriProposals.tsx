import { useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { MoguriSdk, Snapshot } from "@moguri-dev/sdk";
import { Alert } from "./Alert.tsx";
import type { McpServerProposal, SettingChangeProposal } from "./ask-moguri-proposals.ts";
import { liveSnapshot, projectNamed } from "./ask-moguri-scopes.ts";
import { SettingProblem, differences, planChange, protection, same, undone, type AppliedChange, type AskContext, type AskSetting, type Loaded, type PlannedChange, type SettingState } from "./ask-moguri-setting.ts";
import { host } from "./host.ts";
import { SettingsLinkContext, type SettingsLinkTarget } from "./settings-focus.ts";
import { parseSettingsLink, sectionLabel, settingsAddress, settingsLinkTitle } from "./settings-links.ts";

/** Applied changes keep their Undo while the app runs, also after leaving the chat. The key is the message and the card's place in it. */
const appliedChanges = new Map<string, AppliedChange>();
const messageOf = (failure: unknown, fallback: string) => failure instanceof Error && failure.message ? failure.message : fallback;

function SettingsLinkButton({ href, children, target }: { href: string; children: string; target?: SettingsLinkTarget }) {
  const open = useContext(SettingsLinkContext);
  return <button type="button" disabled={!open} title={open ? undefined : "Settings can't be opened from here."} onClick={() => open?.(href, target)}>{children}</button>;
}

/** Waits before a failed read is tried again, for a repository that is mid-commit or a service that is restarting. After that the card offers Try again. */
const READ_RETRY_MS = [500, 2000, 5000];
/** The saved document of a card's setting. A setting in the snapshot is always live; others are read when the card shows, after a save and when the window gets focus. */
function useSavedSetting(setting: AskSetting, context: AskContext | null): { loaded: Loaded | null; problem: string; refresh: () => Promise<void> } {
  const { live } = setting.scope, [answer, setAnswer] = useState<{ loaded: Loaded | null; problem: string }>({ loaded: null, problem: "" }), latest = useRef(context); latest.current = context;
  const reading = useRef(0), retry = useRef<ReturnType<typeof setTimeout>>(undefined);
  const refresh = async (attempt = 0) => {
    if (live || !latest.current) return;
    clearTimeout(retry.current);
    const turn = ++reading.current;
    try { const loaded = await setting.scope.read(latest.current); if (turn === reading.current) setAnswer({ loaded, problem: "" }); }
    catch (failure) {
      if (turn !== reading.current) return;
      if (!(failure instanceof SettingProblem)) console.error(`Reading ${setting.section} / ${setting.name} failed:`, messageOf(failure, "unknown error"));
      setAnswer({ loaded: null, problem: messageOf(failure, "The saved value could not be read.") });
      if (attempt < READ_RETRY_MS.length) retry.current = setTimeout(() => void refresh(attempt + 1), READ_RETRY_MS[attempt]);
    }
  };
  const revision = context?.snapshot.settings.revision, project = context?.projectId;
  useEffect(() => {
    void refresh();
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    return () => { window.removeEventListener("focus", onFocus); clearTimeout(retry.current); reading.current++; };
  }, [context?.sdk, setting, revision, project]);
  if (!live) return { ...answer, refresh };
  if (!context) return { loaded: null, problem: "", refresh };
  try { return { loaded: setting.scope.read(context) as Loaded, problem: "", refresh }; }
  catch (failure) { return { loaded: null, problem: messageOf(failure, "The saved value could not be read."), refresh }; }
}

/** A warning that belongs to the choice in front of the user, so unlike `Alert` it can't be dismissed. */
const Caution = ({ children }: { children: ReactNode }) => <p className="app-alert" data-alert-tone="warning"><span className="app-alert-content">{children}</span></p>;
const CHANGED = "This setting changed since you looked. Check the values shown here again.";
const isLong = (text: string) => text.includes("\n") || text.length > 160;
const Shown = ({ text, name }: { text: string; name: string }) => isLong(text) ? <pre className="setting-proposal-long" tabIndex={0} aria-label={name}>{text}</pre> : <>{text}</>;
/** Now and After, from the saved value and the checked new one. Lists and JSON settings show only what differs. */
function Values({ setting, before, after, state }: { setting: AskSetting; before: unknown; after: unknown; state: SettingState }) {
  if (setting.kind !== "list" && setting.kind !== "structured") return <dl className="setting-proposal-values">
    <dt>Now</dt><dd><Shown name="Value now" text={setting.show(before, state)} /></dd><dt>After</dt><dd><Shown name="Value after" text={setting.show(after, state)} /></dd></dl>;
  const changes = differences(before, after), side = (key: "before" | "after", missing: string): ReactNode => changes.map((change, index) => <div key={index}>
    {change.place && <span className="setting-proposal-place">{change.place}</span>} {change[key] === null ? <em>{missing}</em> : <Shown name={`${change.place || setting.name} ${key === "before" ? "now" : "after"}`} text={change[key]} />}</div>);
  return <dl className="setting-proposal-values"><dt>Now</dt><dd>{side("before", "Not set")}</dd><dt>After</dt><dd>{side("after", "Removed")}</dd></dl>;
}

export function SettingChangeCard({ id, sdk, snapshot, proposal }: { id: string; sdk: MoguriSdk; snapshot: Snapshot; proposal: SettingChangeProposal }) {
  if (proposal.kind === "change") return <ChangeCard id={id} sdk={sdk} snapshot={snapshot} proposal={proposal} />;
  const link = parseSettingsLink(proposal.link)!, target = proposal.kind === "secret" && proposal.item ? { item: proposal.item } : undefined;
  if (proposal.kind === "secret") return <section className="setting-proposal" aria-label={`Enter ${proposal.setting.name} in Settings`}>
    <header><strong>{proposal.setting.name}</strong><span className="fine-print">{sectionLabel(proposal.setting.section)}</span></header>
    <p>Moguri never takes a token, key or password through a chat. Type it in Settings, where it goes straight to your {host.keychain}.</p>
    <footer><SettingsLinkButton href={proposal.link} target={target}>Enter it in Settings</SettingsLinkButton></footer>
  </section>;
  return <section className="setting-proposal" aria-label="Settings suggestion">
    <header><strong>{settingsLinkTitle(link)}</strong></header>
    <p>{proposal.reason}</p>
    <footer><SettingsLinkButton href={proposal.link}>Open in Settings</SettingsLinkButton></footer>
  </section>;
}

/**
 * A settings change Ask Moguri proposed (D94). Now is read from the live settings, never from the model. Apply and Undo are the
 * user's clicks and save with the command and revision Settings itself uses, so a concurrent change is refused and reported
 * instead of being overwritten. A change that can weaken protection or cost money says so and asks a second time.
 */
function ChangeCard({ id, sdk, snapshot, proposal }: { id: string; sdk: MoguriSdk; snapshot: Snapshot; proposal: Extract<SettingChangeProposal, { kind: "change" }> }) {
  const { setting, operation, item } = proposal;
  let place: { context: AskContext; project: string } | null = null, planned: PlannedChange | null = null, reason = "";
  try {
    const only = snapshot.projects.length === 1 ? snapshot.projects[0]!.id : undefined, project = setting.project ? projectNamed(snapshot, proposal.project ?? only) : null;
    place = { context: { sdk, snapshot, ...(project ? { projectId: project.id } : {}), ...(item ? { item } : {}) }, project: project?.name ?? "" };
  } catch (failure) { reason = messageOf(failure, "This project was not found."); }
  const saved = useSavedSetting(setting, place?.context ?? null);
  const [busy, setBusy] = useState<PlannedChange | null>(null), [confirming, setConfirming] = useState<"apply" | "undo" | null>(null), [error, setError] = useState("");
  const [applied, setApplied] = useState(() => appliedChanges.get(id) ?? null), [reverted, setReverted] = useState(false);
  const action = useRef<HTMLButtonElement>(null), cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (confirming) cancel.current?.focus(); }, [confirming]);
  const live = applied && !reverted, state: SettingState | null = saved.loaded && place ? { document: saved.loaded.document, context: place.context } : null;
  reason ||= saved.problem;
  if (state && !reason && !busy && !live) {
    try { planned = planChange(setting, saved.loaded!, place!.context, operation); }
    catch (failure) {
      if (!(failure instanceof SettingProblem)) console.error(`Checking the proposed ${setting.section} / ${setting.name} failed:`, failure);
      reason = failure instanceof SettingProblem ? failure.message : "The proposed value could not be checked.";
    }
  }
  const { name } = setting, where = [sectionLabel(setting.section), name, place?.project, setting.item ? item : ""].filter(Boolean).join(" / ");
  const link = <SettingsLinkButton href={settingsAddress(setting.section, setting.link ?? name)} target={{ ...(place?.context.projectId ? { projectId: place.context.projectId } : {}), ...(item ? { item } : {}) }}>Open in Settings</SettingsLinkButton>;
  const header = <header><strong>Change {name}?</strong><span className="fine-print">{where}</span></header>;
  const plan = busy ?? planned, before = live ? applied.before : plan?.before, after = live ? applied.after : plan?.after;

  if (reason && !live && !busy) return <section className="setting-proposal" aria-label={`Proposed change to ${name}`}>
    {header}<p>{reason}</p>{error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}<p className="fine-print">Nothing was changed.</p><footer>{saved.problem && <button type="button" onClick={() => void saved.refresh()}>Try again</button>}{link}</footer></section>;
  if (!state || !live && !plan) return <section className="setting-proposal" aria-label={`Proposed change to ${name}`} aria-busy={true}>{header}<p role="status">{reason || "Reading the saved value..."}</p><footer>{link}</footer></section>;

  const undoWarning = () => {
    if (!live) return null;
    try { return protection(setting, setting.read(state), setting.read({ ...state, document: undone(state.document, applied.previous, applied.next) }), state); }
    catch { return null; } // The click itself explains why Undo can't run.
  };
  const warning = live ? undoWarning() : plan!.warning, fresh = () => ({ ...place!.context, snapshot: liveSnapshot(place!.context) });
  const run = async (shown: PlannedChange, work: (context: AskContext, latest: Loaded) => Promise<{ target: unknown; done: () => void; save: () => Promise<unknown> }>) => {
    if (busy) return;
    setBusy(shown); setError(""); setConfirming(null);
    action.current?.focus();
    let intent: Awaited<ReturnType<typeof work>> | null = null;
    try { intent = await work(fresh(), await setting.scope.read(fresh())); await intent.save(); intent.done(); }
    catch (failure) {
      console.error(`Saving the proposed change to ${where} failed:`, messageOf(failure, "unknown error"));
      const message = messageOf(failure, "The setting was not saved.");
      // A reply can be lost after the save went through, so ask what is saved before saying nothing changed.
      const now = intent ? await Promise.resolve().then(() => setting.scope.read(fresh())).then((latest) => ({ value: setting.read({ document: latest.document, context: fresh() }) }), () => null) : null;
      if (intent && now && same(now.value, intent.target)) { intent.done(); setError(`The setting was saved, but something after it failed: ${message}`); }
      else setError(intent && !now ? `${message} The saved value can't be read now. Open the setting to check it.` : `${message} Nothing was changed. Try again, or open the setting.`);
    } finally { await saved.refresh(); setBusy(null); }
  };
  // Script trust covers files the value itself does not name, so what the card says is compared too.
  const reads = (value: unknown, { document }: Loaded) => setting.show(value, { document, context: place!.context });
  const apply = () => run(plan!, async (context, latest) => {
    const next = planChange(setting, latest, context, operation);
    if (!same(next.before, plan!.before) || !same(next.after, plan!.after) || next.warning !== plan!.warning || reads(next.after, latest) !== reads(plan!.after, saved.loaded!)) throw new SettingProblem(CHANGED);
    const record: AppliedChange = { before: next.before, after: next.after, previous: latest.document, next: next.next };
    return { target: next.after, save: async () => { if (!next.unchanged) await setting.scope.save(context, next.next, latest); }, done: () => { appliedChanges.set(id, record); setApplied(record); setReverted(false); } };
  });
  const undo = () => run({ before, after, next: null, unchanged: false, warning: null, notice: null }, async (context, latest) => {
    if (reads(before, latest) !== reads(before, saved.loaded!)) throw new SettingProblem(CHANGED);
    const document = undone(latest.document, applied!.previous, applied!.next);
    return { target: applied!.before, save: () => setting.scope.save(context, document, latest), done: () => { appliedChanges.delete(id); setReverted(true); } };
  });
  const start = (kind: "apply" | "undo") => { if (busy) return; setError(""); if (warning) setConfirming(kind); else void (kind === "apply" ? apply() : undo()); };

  const compact = setting.kind !== "list" && setting.kind !== "structured", words = (value: unknown) => { const text = setting.show(value, state); return compact && !isLong(text) ? text : null; };
  const current = live || reverted ? setting.read(state) : null, nothing = !live && plan!.unchanged, notice = !live && !nothing ? plan!.notice : null;
  let assumed: string | null = null;
  if (compact && proposal.assumed !== undefined && !applied && !nothing) {
    try { const value = setting.check(proposal.assumed, state); if (!same(value, before)) assumed = words(value); } catch { /* A wrong guess is not worth a message. */ }
  }
  const said = (lead: string, middle: string) => { const text = words(current); return text ? `${lead} ${name} ${middle} ${text}${lead === "Undone." ? " again" : ""}.` : lead === "Undone." ? `Undone. ${name} is back as it was.` : `Applied. ${name} is saved.`; };
  return <section className="setting-proposal" aria-label={`Proposed change to ${name}`} aria-busy={busy ? true : undefined}>
    {header}
    {nothing ? <p role="status">{words(after) ? `${name} is already set to ${words(after)}.` : `${name} already has this value.`} Nothing to change.</p> : <Values setting={setting} before={before} after={after} state={state} />}
    {assumed !== null && <p className="fine-print">Moguri assumed it was {assumed}. The value shown under Now is the saved one.</p>}
    {notice && <Caution>{notice}</Caution>}
    {!nothing && !live && warning && <Caution><strong>Read this first.</strong> {warning}</Caution>}
    {live && !busy && <p role="status">{said("Applied.", "is now")}</p>}
    {reverted && !busy && <p role="status">{said("Undone.", "is")}</p>}
    {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}
    <footer>
      {/* One button in one place, never disabled, so keyboard focus stays on it from Apply change to Undo and back. */}
      {!nothing && <button ref={action} type="button" className={live ? undefined : "primary"} aria-disabled={busy ? true : undefined} aria-expanded={warning ? confirming !== null : undefined}
        onClick={() => start(live ? "undo" : "apply")}>{live ? "Undo" : "Apply change"}</button>}
      {link}
    </footer>
    {confirming && warning && <div className="setting-proposal-confirm" role="group" aria-label={`Confirm change to ${name}`}>
      <p><strong>{confirming === "undo" ? `Undo the change to ${name}?` : `Change ${name}?`}</strong> {warning}</p>
      <div className="button-row"><button ref={cancel} type="button" onClick={() => { setConfirming(null); action.current?.focus(); }}>Cancel</button>
        <button type="button" className="danger" onClick={() => void (confirming === "undo" ? undo() : apply())}>{confirming === "undo" ? "Yes, undo it" : "Yes, change it"}</button></div>
    </div>}
    {!nothing && !live && <p className="fine-print">{warning ? "Nothing changes until you choose Apply change and confirm it." : "Nothing changes until you choose Apply change."} It saves like the same choice in Settings.</p>}
  </section>;
}

/** An MCP server Ask Moguri prepared (D94). The card saves nothing: it opens the Add a server form filled in, for the user to review and add. */
export function McpServerProposalCard({ proposal }: { proposal: McpServerProposal }) {
  const { transport } = proposal;
  return <section className="setting-proposal" aria-label={`Proposed MCP server ${proposal.name}`}>
    <header><strong>Proposed MCP server: {proposal.name}</strong><span className="fine-print">Integrations / MCP gateway</span></header>
    <dl className="setting-proposal-values">{transport.type === "stdio" ? <>
      <dt>Runs as</dt><dd>A command on {host.thisComputer} (stdio)</dd><dt>Command</dt><dd><code>{transport.command}</code></dd>
      <dt>Arguments</dt><dd>{transport.args.length ? <code>{transport.args.join(" ")}</code> : "None"}</dd></> : <>
      <dt>Runs as</dt><dd>A remote URL (Streamable HTTP)</dd><dt>URL</dt><dd><code>{transport.url}</code></dd>
      <dt>Sign-in</dt><dd>{transport.auth === "oauth" ? "OAuth" : transport.auth === "bearer" ? "Bearer token" : "None"}</dd></>}</dl>
    <footer><SettingsLinkButton href={settingsAddress("mcpServers", "MCP server name")} target={{ mcp: proposal }}>Review in Settings</SettingsLinkButton></footer>
    <p className="fine-print">Nothing is added yet. Review in Settings fills the Add a server form; you check it, add it and sign in yourself. Moguri never stores a token for you, and every tool call still needs your approval.</p>
  </section>;
}

export function InvalidProposalNote({ reason }: { reason: string }) {
  return <p className="setting-proposal-invalid fine-print" role="note">{reason}</p>;
}
