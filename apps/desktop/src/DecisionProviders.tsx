import { useCallback, useEffect, useState, type ChangeEvent, type ReactNode } from "react";
import { defaultLayaSettings, type DecisionProviderStatus, type DecisionSettings, type LayaSettings, type ModelInfo, type MoguriSdk, type TypedDecisionProviderId } from "@moguri-dev/sdk";
import { Alert } from "./Alert.tsx";
import { SettingsInput } from "./SettingsFields.tsx";

const CHECKPOINTS: Record<LayaSettings["checkpoint"], string> = { english: "English", multilingual: "Multilingual", "typed-decisions": "Typed decisions" };
const NOTES: Record<DecisionProviderStatus["provider"], string> = {
  "bounded-model": "A model you already use answers each question.",
  jev: "TypeSafe's hosted service. It needs a key and a price under Budgets.",
  laya: "A server you run yourself. It needs an address and the exact revision it has loaded.",
};
const problemText = (problem: unknown, fallback: string) => problem instanceof Error ? problem.message : fallback;

/** Settings / Models / Decision providers: who answers Autopilot's questions. The rest of the policy stays in the JSON editor below it. */
export function DecisionProviders({ sdk, value, models, revision, disabled, save }: {
  sdk: MoguriSdk; value: DecisionSettings; models: readonly ModelInfo[]; revision: number; disabled: boolean; save: (patch: Partial<DecisionSettings>) => void;
}) {
  const [providers, setProviders] = useState<DecisionProviderStatus[] | null>(null), [error, setError] = useState(""), [busy, setBusy] = useState(false), [key, setKey] = useState("");
  const laya = value.laya ?? defaultLayaSettings();
  const [draft, setDraft] = useState<{ modelId?: string; baseUrl?: string; revision?: string }>({});
  const read = useCallback(async (check = false) => {
    try { setProviders(await sdk.decisions.providers(check)); setError(""); }
    catch (problem) { const text = problemText(problem, "The decision providers could not be read."); console.error("Decision providers:", text); setError(text); }
  }, [sdk]);
  useEffect(() => { void read(); }, [read, revision]);
  useEffect(() => { setKey(""); setDraft({}); }, [value.provider]);
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true); setError("");
    try { await action(); setKey(""); await read(); }
    catch (problem) { const text = problemText(problem, "Nothing was changed."); console.error("Decision providers:", text); setError(text); }
    finally { setBusy(false); }
  };
  const off = disabled || busy, selected = providers?.find((entry) => entry.provider === value.provider), saveLaya = (patch: Partial<LayaSettings>) => save({ laya: { ...laya, ...patch } });
  // The model ID belongs to one provider, so another provider starts without it. Laya keeps its own settings.
  const choose = (provider: DecisionSettings["provider"]) => save({ provider, ...(provider === "laya" ? { laya } : { modelId: null }) });
  const loaded = selected?.provider === "laya" ? selected.loaded?.[laya.checkpoint] : undefined;
  const keyInput = { type: "password", autoComplete: "off", spellCheck: false, maxLength: 4096, value: key, disabled: off, placeholder: selected?.keySaved ? "Replace the saved key" : "Paste the key", onChange: (event: ChangeEvent<HTMLInputElement>) => setKey(event.target.value) } as const;
  const keyForm = (provider: TypedDecisionProviderId, field: ReactNode) => <form className="button-row" onSubmit={(event) => { event.preventDefault(); void run(() => sdk.decisions.setKey(provider, key.trim())); }}>
    {field}
    <button type="submit" disabled={off || !key.trim()}>Save key</button>{selected?.keySaved && <button type="button" disabled={off} onClick={() => void run(() => sdk.decisions.clearKey(provider))}>Remove key</button>}
  </form>;
  return <>
    <label className="check-setting"><SettingsInput type="checkbox" aria-label="Use decision advice" checked={value.enabled} disabled={off} onChange={(event) => save({ enabled: event.target.checked })} />Use decision advice</label>
    <fieldset className="decision-providers" disabled={off}><legend>Who answers</legend>{(["bounded-model", "jev", "laya"] as const).map((id) => {
      const status = providers?.find((entry) => entry.provider === id);
      return <label key={id} className={value.provider === id ? "selected" : undefined}><SettingsInput type="radio" name="decision-provider" aria-label={`Decide with ${status?.name ?? id}`} checked={value.provider === id} onChange={() => choose(id)} />
        <span><strong>{status?.name ?? id}</strong>{status && <span className="decision-state" data-ready={status.ready}>{status.ready ? "Ready" : "Not ready"}</span>}{status && !status.qualified && id !== "bounded-model" && <span className="decision-state">Not proven yet</span>}
          <small>{NOTES[id]}</small>{status && value.provider === id && <small role="status">{status.reason}</small>}</span></label>;
    })}</fieldset>
    {value.provider === "bounded-model" && <label className="setting-field">Model that decides<select aria-label="Model that decides" value={value.modelId ?? ""} disabled={off} onChange={(event) => save({ modelId: event.target.value || null })}>
      <option value="">Choose a model</option>{value.modelId && !models.some((model) => model.id === value.modelId) && <option value={value.modelId}>{value.modelId}</option>}{models.map((model) => <option key={model.id} value={model.id}>{model.name}, {model.source}</option>)}</select></label>}
    {value.provider === "jev" && <>
      <form className="button-row" onSubmit={(event) => { event.preventDefault(); save({ modelId: (draft.modelId ?? "").trim() || null }); }}><label className="setting-field">Jev version<SettingsInput aria-label="Jev version" value={draft.modelId ?? value.modelId ?? ""} maxLength={128} disabled={off} placeholder="A full version, not latest" onChange={(event) => setDraft({ ...draft, modelId: event.target.value })} /></label>
        <button type="submit" disabled={off || draft.modelId === undefined || draft.modelId.trim() === (value.modelId ?? "")}>Save</button></form>
      {keyForm("jev", <label className="setting-field">TypeSafe key<SettingsInput aria-label="TypeSafe key" {...keyInput} /></label>)}</>}
    {value.provider === "laya" && <>
      <form className="decision-laya" onSubmit={(event) => { event.preventDefault(); saveLaya({ baseUrl: (draft.baseUrl ?? laya.baseUrl).trim(), revision: (draft.revision ?? laya.revision).trim() }); }}>
        <label className="setting-field">Laya address<SettingsInput aria-label="Laya address" value={draft.baseUrl ?? laya.baseUrl} maxLength={2048} disabled={off} onChange={(event) => setDraft({ ...draft, baseUrl: event.target.value })} /></label>
        <label className="setting-field">Laya checkpoint<select aria-label="Laya checkpoint" value={laya.checkpoint} disabled={off} onChange={(event) => { setDraft({ ...draft, revision: undefined }); saveLaya({ checkpoint: event.target.value as LayaSettings["checkpoint"], revision: "" }); }}>{Object.entries(CHECKPOINTS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
        <label className="setting-field">Laya revision<SettingsInput aria-label="Laya revision" value={draft.revision ?? laya.revision} maxLength={40} disabled={off} placeholder="40 characters" onChange={(event) => setDraft({ ...draft, revision: event.target.value })} /></label>
        <div className="button-row"><button type="submit" disabled={off || (draft.baseUrl ?? laya.baseUrl).trim() === laya.baseUrl && (draft.revision ?? laya.revision).trim() === laya.revision || !/^(?:[a-f0-9]{40})?$/.test((draft.revision ?? laya.revision).trim()) || !(draft.baseUrl ?? laya.baseUrl).trim()}>Save</button>
          <button type="button" disabled={off} onClick={() => { setBusy(true); void read(true).finally(() => setBusy(false)); }}>Check the server</button>
          {loaded && loaded !== laya.revision && <button type="button" disabled={off} onClick={() => { setDraft({ ...draft, revision: undefined }); saveLaya({ revision: loaded }); }}>Use the loaded revision</button>}</div></form>
      <label className="check-setting"><SettingsInput type="checkbox" aria-label="Laya needs a key" checked={laya.auth} disabled={off} onChange={(event) => saveLaya({ auth: event.target.checked })} />Laya needs a key</label>
      {laya.auth && keyForm("laya", <label className="setting-field">Laya key<SettingsInput aria-label="Laya key" {...keyInput} /></label>)}</>}
    <label className="check-setting"><SettingsInput type="checkbox" aria-label="Allow questions to leave this computer" checked={value.allowHosted} disabled={off} onChange={(event) => save({ allowHosted: event.target.checked })} />Allow questions to leave this computer</label>
    {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}
  </>;
}
