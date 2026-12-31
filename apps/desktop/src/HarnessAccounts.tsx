import { useState } from "react";
import { DEFAULT_PLAN_WARNING_PERCENT, MAX_HARNESS_ACCOUNTS, accountUsageRows, harnessAccountLabel, harnessAccountLabelViolation, limitAlternatives,
  type AccountHarness, type AccountUsageRow, type HarnessAccount, type HarnessAccountGroup, type LimitAlternatives, type MoguriSdk, type Session, type Snapshot } from "@moguri-dev/sdk";
import { Alert } from "./Alert.tsx";
import { ACCOUNT_SIGN_IN_RULE, DEFAULT_ACCOUNT_RULE, LIMIT_SWITCH_RULE, SIGN_IN_LABELS, alternativeUsage, removeRefusal, selectRefusal, signInCommandLine, usageRowFreshness } from "./harness-accounts.ts";
import { Icon } from "./Icon.tsx";
import { hostIs } from "./host.ts";
import { ModelChoices } from "./ModelChoices.tsx";
import { ModalDialog } from "./ModalDialog.tsx";
import { dayTime } from "./times.tsx";

const failure = (error: unknown) => error instanceof Error ? error.message : "The accounts were not changed.";
type Target = { harness: AccountHarness; account: HarnessAccount };

function AccountRow({ group, account, row, busy, rename, select, remove }: {
  group: HarnessAccountGroup; account: HarnessAccount; row: AccountUsageRow | undefined; busy: boolean;
  rename: (label: string) => Promise<boolean>; select: () => void; remove: () => void;
}) {
  const [draft, setDraft] = useState<string | null>(null), name = harnessAccountLabel(account);
  const violation = draft === null ? null : harnessAccountLabelViolation(draft), refusedSelect = selectRefusal(account), refusedRemove = removeRefusal(account);
  return <li className="harness-account" data-account-id={account.id} data-account-active={account.active || undefined}>
    <div className="harness-account-head"><strong>{name}</strong>
      {account.kind === "default" && <span className="harness-account-tag">Default</span>}
      {account.active && <span className="harness-account-tag" data-selected>Selected</span>}
      <span className="fine-print">{SIGN_IN_LABELS[account.signedIn]}{account.checkedAt ? `, checked ${dayTime(account.checkedAt)}` : ""}</span></div>
    {account.diagnostic && <p className="fine-print">{account.diagnostic}</p>}
    <p className="fine-print harness-account-usage"><span>Usage: {row?.summary ?? "Unknown"}.</span> {row?.source && <span>Source: {row.source}</span>} <span>{row ? usageRowFreshness(row, dayTime) : "Not read yet."}</span></p>
    {account.signIn && <div className="harness-account-sign-in"><span className="fine-print">To sign in, run this in your own terminal:</span>
      <code aria-label={`Sign-in command for ${account.label}`}>{signInCommandLine(account.signIn, hostIs === "windows")}</code>
      <span className="fine-print">{ACCOUNT_SIGN_IN_RULE}</span></div>}
    {account.kind === "default" && group.multiple && <p className="fine-print">{DEFAULT_ACCOUNT_RULE}</p>}
    {draft === null ? <div className="button-row">
      {group.multiple && !account.active && <button type="button" disabled={busy || refusedSelect !== null} onClick={select} aria-label={`Use ${account.label} for ${group.name}`}>Use this account</button>}
      {group.multiple && !account.active && refusedSelect && <span className="fine-print">{refusedSelect}</span>}
      <button type="button" disabled={busy} onClick={() => setDraft(account.label)} aria-label={`Rename ${account.label}`}>Rename</button>
      {account.kind === "managed" && <button type="button" disabled={busy || refusedRemove !== null} onClick={remove} aria-label={`Remove ${account.label}`}>Remove…</button>}
      {account.kind === "managed" && refusedRemove && <span className="fine-print">{refusedRemove}</span>}
    </div> : <form className="harness-account-form" onSubmit={(event) => { event.preventDefault(); if (!violation) void rename(draft.trim()).then((done) => { if (done) setDraft(null); }); }}>
      <input aria-label={`New name for ${account.label}`} value={draft} disabled={busy} autoFocus onChange={(event) => setDraft(event.target.value)} />
      <button type="submit" className="primary" disabled={busy || violation !== null || draft.trim() === account.label}>Save name</button>
      <button type="button" className="quiet" disabled={busy} onClick={() => setDraft(null)}>Cancel</button>
      {violation && <span className="fine-print" role="status">{violation}</span>}
    </form>}
  </li>;
}

function AddAccount({ group, busy, add }: { group: HarnessAccountGroup; busy: boolean; add: (label: string) => Promise<boolean> }) {
  const [label, setLabel] = useState(""), violation = label ? harnessAccountLabelViolation(label) : null, full = group.accounts.length >= MAX_HARNESS_ACCOUNTS;
  if (full) return <p className="fine-print">{group.name} has {MAX_HARNESS_ACCOUNTS} accounts, the most one profile keeps. Remove one to add another.</p>;
  return <form className="harness-account-form harness-account-add" onSubmit={(event) => { event.preventDefault(); if (label.trim() && !violation) void add(label.trim()).then((done) => { if (done) setLabel(""); }); }}>
    <div className="harness-account-add-row"><input aria-label={`Name for a new ${group.name} account`} placeholder="Account name, for example Work" value={label} disabled={busy} onChange={(event) => setLabel(event.target.value)} />
    <button type="submit" disabled={busy || !label.trim() || violation !== null}>Add account</button></div>
    {violation && <span className="fine-print" role="status">{violation}</span>}
  </form>;
}

/** D128: the accounts of each agent harness in this profile, with each account's own sign-in state and plan usage. */
export function HarnessAccountsSettings({ sdk, snapshot, disabled }: { sdk: MoguriSdk; snapshot: Snapshot; disabled: boolean }) {
  const [busy, setBusy] = useState(false), [refreshing, setRefreshing] = useState(false), [error, setError] = useState(""), [removing, setRemoving] = useState<Target | null>(null);
  const view = snapshot.harnessAccounts;
  if (!view) return null;
  const rows = accountUsageRows(snapshot, Date.now(), snapshot.settings.values.interactions.planWarningPercent ?? DEFAULT_PLAN_WARNING_PERCENT);
  const run = async (action: () => Promise<unknown>): Promise<boolean> => {
    setBusy(true); setError("");
    try { await action(); return true; }
    catch (problem) { const text = failure(problem); console.error("Agent accounts:", text); setError(text); return false; }
    finally { setBusy(false); }
  };
  const locked = disabled || busy;
  return <section className="harness-accounts" aria-label="Agent accounts" aria-busy={busy}>
    <header><h3>Agent accounts</h3>
      <button type="button" disabled={locked} onClick={() => { setRefreshing(true); void run(async () => { await sdk.accounts.refresh(); await sdk.models.refreshPlanUsage(); }).finally(() => setRefreshing(false)); }}><Icon name="Refresh" />{refreshing ? "Refreshing accounts..." : "Refresh accounts"}</button></header>
    <p className="fine-print">Keep several sign-ins of one agent in this profile and choose which one new turns use. Each added account is an empty folder Moguri owns; the agent signs in to it by itself. A running turn keeps the account it started with.</p>
    {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}
    {view.harnesses.map((group) => <section key={group.harness} className="harness-account-group" aria-label={`${group.name} accounts`}>
      <h4>{group.name}</h4>
      {!group.multiple && <p className="fine-print" data-single-account>One account only. {group.reason}</p>}
      <ul>{group.accounts.map((account) => <AccountRow key={account.id} group={group} account={account} busy={locked}
        row={rows.find((row) => row.harness === group.harness && row.account.id === account.id)}
        rename={(label) => run(() => sdk.accounts.rename(group.harness, account.id, label))}
        select={() => void run(() => sdk.accounts.select(group.harness, account.id))}
        remove={() => setRemoving({ harness: group.harness, account })} />)}</ul>
      {group.multiple && <AddAccount group={group} busy={locked} add={(label) => run(() => sdk.accounts.add(group.harness, label))} />}
    </section>)}
    {removing && <ModalDialog label="Remove account" className="harness-account-remove" busy={busy} close={() => setRemoving(null)}>
      <header><h2>Remove {removing.account.label}?</h2></header>
      <p>This deletes the folder Moguri created for this account, with the sign-in the agent keeps in it. Chats keep their history. The default sign-in and your other accounts are not touched.</p>
      <footer><button type="button" disabled={busy} onClick={() => setRemoving(null)}>Cancel</button>
        <button type="button" className="danger" disabled={busy} onClick={() => void run(() => sdk.accounts.remove(removing.harness, removing.account.id, removing.account.id)).then(() => setRemoving(null))}>Remove account</button></footer>
    </ModalDialog>}
  </section>;
}

export function LimitAlternativesList({ snapshot, alternatives, now, busy, pick }: {
  snapshot: Snapshot; alternatives: LimitAlternatives; now: number; busy: boolean; pick: (alternative: { kind: "account"; accountId: string } | { kind: "model"; modelId: string }) => void;
}) {
  const offered = new Set(alternatives.models.filter((model) => model.offered).map((model) => model.modelId)), offeredModels = snapshot.provider.models.filter((model) => offered.has(model.id));
  const refusedModels = alternatives.models.filter((model) => !model.offered);
  const [modelId, setModelId] = useState(""), chosen = offeredModels.find((model) => model.id === modelId) ?? offeredModels.find((model) => !model.older) ?? offeredModels[0];
  return <div className="limit-alternatives" role="group" aria-label="Continue on another account or model">
    <strong>Continue on another account or model</strong>
    <p className="fine-print">{LIMIT_SWITCH_RULE}</p>
    {alternatives.accounts.length > 0 && <ul aria-label="Other accounts">{alternatives.accounts.map((account) => <li key={account.accountId} data-offered={account.offered}>
      <span><strong>{account.label}</strong> <span className="fine-print">{alternativeUsage(account, now, dayTime)}</span></span>
      {account.offered ? <button type="button" disabled={busy} onClick={() => pick({ kind: "account", accountId: account.accountId })}>Continue on {account.label}</button> :
        <span className="fine-print">Not offered: {account.reason ?? "no reason was given"}</span>}
    </li>)}</ul>}
    {alternatives.accountsNote && <p className="fine-print">{alternatives.accountsNote}</p>}
    {chosen && <div className="button-row"><select aria-label="Other model" value={chosen.id} disabled={busy} onChange={(event) => setModelId(event.target.value)}>
      <ModelChoices snapshot={snapshot} models={offeredModels} /></select>
      <button type="button" disabled={busy} onClick={() => pick({ kind: "model", modelId: chosen.id })}>Continue with this model</button></div>}
    {!chosen && <p className="fine-print">No other model can be offered.</p>}
    {refusedModels.length > 0 && <details><summary>{refusedModels.length === 1 ? "1 model is not offered" : `${refusedModels.length} models are not offered`}</summary>
      <ul aria-label="Models not offered">{refusedModels.map((model) => <li key={model.modelId}><span>{model.name}</span> <span className="fine-print">{model.reason ?? "no reason was given"}</span></li>)}</ul></details>}
  </div>;
}

/** D128: at a usage limit, the other accounts and models this chat may continue on. The user picks; nothing is chosen for them. */
export function LimitAlternativesOffer({ sdk, snapshot, session, busy, act }: {
  sdk: MoguriSdk; snapshot: Snapshot; session: Session; busy: boolean; act: (operation: () => Promise<unknown>) => void;
}) {
  const now = Date.now(), alternatives = limitAlternatives(snapshot, session, now);
  if (!alternatives) return null;
  return <LimitAlternativesList snapshot={snapshot} alternatives={alternatives} now={now} busy={busy} pick={(alternative) => act(() => sdk.sessions.switchLimit(session.id, alternative))} />;
}
