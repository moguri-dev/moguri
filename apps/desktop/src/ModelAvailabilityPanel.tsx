import { useEffect, useRef, useState } from "react";
import { AGENT_HARNESSES, agentHarnessProduct, fuzzyMatch, type AgentHarness, type MoguriSdk, type Snapshot } from "@moguri-dev/sdk";
import { SettingsHelp, SettingsInput } from "./SettingsFields.tsx";
import { Alert } from "./Alert.tsx";
import { ProviderLogo, providerLogoId } from "./ProviderLogo.tsx";
import { Icon } from "./Icon.tsx";
import { GroupedModelList, modelPriceText } from "./GroupedModelList.tsx";
import { switchModelGroup } from "./model-group-switch.ts";
import { recheckAgentSignIn } from "./agent-sign-in.ts";

type AvailabilityChange = { kind: "provider" | "model" | "group"; id: string; enabled: boolean } | { kind: "star"; id: string } | { kind: "refresh" };
export function ModelAvailabilityPanel({ sdk, snapshot, disabled, onBusy }: {
  sdk: MoguriSdk; snapshot: Snapshot; disabled: boolean; onBusy: (busy: boolean) => void;
}) {
  const [search, setSearch] = useState(""), [change, setChange] = useState<AvailabilityChange | null>(null), [error, setError] = useState("");
  const pending = useRef(false), catalogue = snapshot.provider.catalogue, busy = change !== null;
  useEffect(() => () => onBusy(false), [onBusy]);
  useEffect(() => { recheckAgentSignIn(sdk, "providers settings opened"); }, [sdk]);
  const run = async (next: AvailabilityChange, action: () => Promise<unknown>) => {
    if (pending.current) return;
    pending.current = true; setChange(next); if (next.kind !== "refresh" && next.kind !== "star") onBusy(true); setError("");
    try { await action(); }
    catch (error) { setError(error instanceof Error ? error.message : "The change couldn't be confirmed. Check the current setting before retrying."); }
    finally { pending.current = false; setChange(null); if (next.kind !== "refresh" && next.kind !== "star") onBusy(false); }
  };
  if (!catalogue) return <p role="status">Loading providers...</p>;
  const providerName = (id?: string) => catalogue.providers.find((provider) => provider.id === id)?.name ?? id ?? "Unknown provider";
  const entries = new Map(catalogue.models.map((model) => [model.apiModelId, model] as const)), favorites = snapshot.settings.values.favoriteModels ?? [];
  const models = catalogue.models.filter((model) => fuzzyMatch(search, `${model.name} ${model.apiModelId} ${model.offerings.map((entry) => providerName(entry.model.providerId)).join(" ")}`));
  return <section className="model-availability" aria-label="Provider and model availability">
    <div className="provider-section-header">
      <SettingsHelp label="About provider availability" target={<h3>Availability</h3>}>Turning a provider off hides its models from new chats in this profile but keeps its sign-in. Calls already made are unaffected.</SettingsHelp>
      <button type="button" disabled={disabled || busy} aria-label="Refresh available models" onClick={() => void run({ kind: "refresh" }, () => sdk.models.refresh())}>
        {change?.kind === "refresh" ? "Refreshing models..." : "Refresh available models"}
      </button>
    </div>
    <p className="fine-print">Models refresh when the app opens. A signed-out agent harness is checked again when you return to Moguri, open this page or open a model list. Refresh again after changing an account or starting a local server.</p>
    <div className="model-provider-list">{catalogue.providers.map((provider) => <div className="model-provider-row" key={provider.id}>
      <ProviderLogo logo={providerLogoId(provider)} fallback={provider.scope === "remote" ? "Globe" : "House"} />
      <div><strong>{provider.name}</strong><small>{provider.scope === "copilot" ? "GitHub Copilot" : provider.scope === "remote" ? "Configured SSH endpoint" : provider.scope === "agent" ? `Your installed ${(AGENT_HARNESSES as readonly string[]).includes(provider.source) ? agentHarnessProduct(provider.source as AgentHarness) : provider.name}` : provider.scope === "hosted" ? "Your hosted account" : "Configured local endpoint"} / {provider.enabled ? provider.status : "disabled"}</small>
        {provider.diagnostic && <small>{provider.diagnostic}</small>}</div>
      <label className="check-setting"><SettingsInput type="checkbox" aria-label={`Enable provider ${provider.name}`}
        checked={change?.kind === "provider" && change.id === provider.id ? change.enabled : provider.enabled} disabled={disabled || busy}
        onChange={(event) => { const enabled = event.target.checked; void run({ kind: "provider", id: provider.id, enabled }, () => sdk.models.setProviderEnabled(provider.id, enabled, snapshot.settings.revision)); }} /><span className="sr-only">Enable {provider.name}</span></label>
    </div>)}</div>
    <SettingsHelp label="About selectable models" target={<h3>Enabled models and sources</h3>}>Only enabled models appear in model pickers, /model and routing. A model several providers offer is listed under each of them and can be chosen, starred and turned off per provider. Kupo settings choose the provider Kupo prefers.</SettingsHelp>
    <label className="setting-field">Search models<SettingsInput type="search" aria-label="Search model availability" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Model, ID or provider" /></label>
    <p className="fine-print">{catalogue.models.filter((model) => model.diagnostic === null).length} selectable / {catalogue.models.length} known model{catalogue.models.length === 1 ? "" : "s"}.</p>
    <p className="fine-print" role="status" aria-label="Model availability saving">{change?.kind === "refresh" ? "Refreshing available models..." : busy ? "Saving availability..." : "Changes save automatically."}</p>
    <GroupedModelList label="Models by provider" query={search} priceInRow emptyText="No models yet. Sign in or configure a provider."
      items={models.flatMap((model) => model.offerings.map((offering) => ({ key: offering.model.id, model: { ...offering.model, name: model.name },
        provider: catalogue.providers.find((provider) => provider.id === offering.model.providerId) ?? null, price: snapshot.modelPrices?.[offering.model.id] ?? null })))}
      labSwitch={(items, name) => {
        const switched = items.map((item) => {
          const model = catalogue.models.find((entry) => entry.offerings.some((offering) => offering.model.id === item.key))!;
          return { apiModelId: model.apiModelId, offeringId: item.key, shared: model.offerings.length > 1, on: model.enabled && !model.offerings.find((entry) => entry.model.id === item.key)!.disabled };
        }), on = switched.filter((item) => item.on).length;
        return <label className="check-setting"><span className="fine-print">{on} on</span><SettingsInput type="checkbox" aria-label={`Enable all ${name} models`}
          checked={change?.kind === "group" && change.id === name ? change.enabled : on > 0} disabled={disabled || busy}
          onChange={(event) => { const enabled = event.target.checked; void run({ kind: "group", id: name, enabled }, async () => {
            const settings = sdk.settings.get();
            if (!settings) throw new Error("Reconnect this profile before changing its models.");
            await sdk.settings.update({ ...settings.values, modelPreferences: switchModelGroup(settings.values.modelPreferences, switched, enabled) }, settings.revision);
          }); }} /></label>;
      }}
      row={(item) => {
        // One row per offering, under its own provider: the same model from two providers is two rows, each selectable by itself (D125).
        const model = entries.get(item.model.apiModelId ?? item.key) ?? catalogue.models.find((entry) => entry.offerings.some((offering) => offering.model.id === item.key))!;
        const offering = model.offerings.find((entry) => entry.model.id === item.key)!, shared = model.offerings.length > 1, from = providerName(offering.model.providerId);
        const name = shared ? `${model.apiModelId} from ${from}` : model.apiModelId, on = model.enabled && !offering.disabled, starred = favorites.includes(item.key);
        const selectable = snapshot.provider.models.some((entry) => entry.id === item.key);
        return <div className="model-availability-row" role="group" aria-label={`Model ${name}`}>
          <div><strong>{model.name}</strong><code>{model.apiModelId}</code>
            {shared && <small>{model.sourceModelId === item.key ? "Preferred provider for this model" : `Also offered by ${model.offerings.filter((entry) => entry.model.id !== item.key).map((entry) => providerName(entry.model.providerId)).join(", ")}`}</small>}
            {model.diagnostic ? <small>{model.diagnostic}</small> : shared && !selectable && <small>{offering.disabled ? "This provider's offering is off in this profile." : !offering.available ? "This provider does not offer it right now." : "Its provider is disabled."}</small>}</div>
          <span className="model-price">{modelPriceText(item.price, item.provider)}</span>
          <button type="button" className="icon-button model-star" aria-pressed={starred} aria-label={`${starred ? "Unstar" : "Star"} ${name}`} title={starred ? "Remove from Starred" : "Add to Starred"}
            disabled={disabled || busy || !starred && !selectable} onClick={() => void run({ kind: "star", id: item.key }, () => sdk.models.setFavorite(item.key, !starred, snapshot.settings.revision))}><Icon name="Star" /></button>
          <label className="check-setting"><SettingsInput type="checkbox" aria-label={`Enable model ${name}`}
            checked={change?.kind === "model" && change.id === item.key ? change.enabled : on} disabled={disabled || busy}
            onChange={(event) => { const enabled = event.target.checked; void run({ kind: "model", id: item.key, enabled }, async () => {
              if (!shared) return sdk.models.setEnabled(model.apiModelId, enabled, snapshot.settings.revision);
              // Turning one provider's offering on also turns the model itself back on; turning it off leaves the other providers alone.
              if (enabled && !model.enabled) await sdk.models.setEnabled(model.apiModelId, true, snapshot.settings.revision);
              if (!enabled || offering.disabled) await sdk.models.setOfferingEnabled(item.key, enabled, sdk.settings.get()?.revision);
            }); }} /><span className="sr-only">Enable {model.name}{shared ? ` from ${from}` : ""}</span></label>
        </div>; }} />
    {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}
  </section>;
}
