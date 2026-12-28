import { useEffect, useState } from "react";
import { envLabel, type AutomaticKupoSettings, type KupoDecisionModel, type MoguriSdk, type RoutingDecision, type Snapshot } from "@moguri-dev/sdk";
import { Alert } from "./Alert.tsx";
import { MORE_MODELS } from "./GroupedModelList.tsx";
import { SettingsHelp } from "./SettingsFields.tsx";

export const decisionLatency = (latencyMs: number): string => `${(latencyMs / 1000).toFixed(2)} s`;

const choiceLabel = (model: KupoDecisionModel) => [model.name, model.warning ? `${model.location}, usually slower` : model.location,
  model.environments.length ? model.environments.map(envLabel).join(", ") : "unavailable"].join(" / ");

/** The picker itself (D115). `choices` is null until the service has answered; the saved choice and Automatic stay offered either way. `olderIds` are the older model versions, listed last under "More models". */
export function KupoDecisionModelField({ selectedId, choices, olderIds = [], error, disabled, save, retry }: {
  selectedId: string | null; choices: KupoDecisionModel[] | null; olderIds?: readonly string[]; error: string; disabled: boolean; save: (modelId: string | null) => void; retry: () => void;
}) {
  const selected = choices?.find((model) => model.modelId === selectedId), blocked = choices?.filter((model) => !model.environments.length) ?? [];
  const notice = selected ? selected.environments.length ? null : selected.reason :
    selectedId && choices ? `The saved decision model ${selectedId} is not available in this profile. Choose another one or Automatic.` : null;
  const older = choices?.filter((model) => olderIds.includes(model.modelId)) ?? [];
  const option = (model: KupoDecisionModel) => <option key={model.modelId} value={model.modelId} data-model-id={model.modelId} disabled={!model.environments.length} title={model.reason ?? undefined}>{choiceLabel(model)}</option>;
  return <>
    <SettingsHelp label="About the decision model" target={<h3>Decision model</h3>}>This model picks the workflow and models for each request. It doesn't answer the task unless it is also in Kupo's pool. If it can't decide, the turn stops; no other model replaces it.</SettingsHelp>
    <label className="setting-field">Model that decides<select aria-label="Kupo decision model" value={selectedId ?? ""} disabled={disabled} onChange={(event) => save(event.target.value || null)}>
      <option value="">Automatic (Kupo picks from its own pool)</option>
      {selectedId && !selected && <option value={selectedId} disabled>{choices ? `Saved unavailable model: ${selectedId}` : selectedId}</option>}
      {choices?.filter((model) => !older.includes(model)).map(option)}
      {older.length > 0 && <optgroup label={MORE_MODELS} data-model-group="older">{older.map(option)}</optgroup>}
    </select></label>
    {!choices && !error && <p className="fine-print" role="status">Reading decision models...</p>}
    {error && <><Alert as="p" className="inline-error" role="alert">{`Decision models could not be read: ${error} Your saved choice is unchanged.`}</Alert>
      <button type="button" className="quiet" onClick={retry}>Try again</button></>}
    {notice && <Alert as="p" tone="warning" className="settings-warning">{notice}</Alert>}
    {selected?.warning && <Alert as="p" tone="warning" className="settings-warning">{selected.warning.message}</Alert>}
    {blocked.length > 0 && <details><summary>{`Why ${blocked.length} ${blocked.length === 1 ? "model" : "models"} can't decide`}</summary>
      <ul className="kupo-decision-reasons">{blocked.map((model) => <li key={model.modelId}><strong>{model.name}</strong><small>{model.reason}</small></li>)}</ul></details>}
  </>;
}

export function KupoDecisionModelPicker({ sdk, snapshot, policy, disabled, save }: {
  sdk: MoguriSdk; snapshot: Snapshot; policy: AutomaticKupoSettings; disabled: boolean; save: (patch: Partial<AutomaticKupoSettings>) => void;
}) {
  const [choices, setChoices] = useState<KupoDecisionModel[] | null>(null), [error, setError] = useState(""), [attempt, setAttempt] = useState(0);
  const scope = JSON.stringify([sdk.profileId, snapshot.settings.revision, snapshot.policy.revision, snapshot.provider.models]);
  // While a switch back to automatic Kupo is still being saved, the service has no decision model to report yet.
  const automatic = snapshot.settings.values.kupo.workflow === "auto";
  useEffect(() => {
    if (!automatic) return;
    let current = true;
    setError("");
    void sdk.routing.decisionModels().then(({ models }) => { if (current) setChoices(models); }, (error: unknown) => {
      if (!current) return;
      console.error("Kupo's decision models could not be read:", error);
      setChoices(null); setError(error instanceof Error ? error.message : "The service did not answer.");
    });
    return () => { current = false; };
  }, [sdk, scope, attempt]);
  return <KupoDecisionModelField selectedId={policy.decisionModelId ?? null} choices={choices} error={error} disabled={disabled}
    olderIds={snapshot.provider.models.filter((model) => model.older).map((model) => model.id)}
    save={(decisionModelId) => save({ decisionModelId })} retry={() => setAttempt((value) => value + 1)} />;
}

export function KupoDecisionWarnings({ decision }: { decision: RoutingDecision | undefined }) {
  return decision?.warnings.map((warning) => <Alert as="p" tone="warning" className="settings-warning" key={warning.code}>{warning.message}</Alert>);
}
export function KupoDecisionSummary({ decision, name }: { decision: RoutingDecision; name: string }) {
  return <><p className="fine-print">{`Last decision: ${name} (${decision.location}) in ${decisionLatency(decision.latencyMs)}.`}</p><KupoDecisionWarnings decision={decision} /></>;
}
