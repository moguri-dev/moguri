import { useRef, useState } from "react";
import type { MoguriSdk, Snapshot } from "@moguri-dev/sdk";
import { Alert } from "./Alert.tsx";
import { SettingsHelp } from "./SettingsFields.tsx";

/**
 * For each model two or more enabled providers offer: the provider Kupo uses when its policy names the model without one (D125).
 * A policy that names an offering always runs on that offering; this only decides the unnamed case.
 */
export function KupoProviderChoices({ sdk, snapshot, disabled }: { sdk: MoguriSdk; snapshot: Snapshot; disabled: boolean }) {
  const [saving, setSaving] = useState<string | null>(null), [error, setError] = useState(""), pending = useRef(false);
  const choices = sdk.models.providerChoices();
  if (!choices.length) return null;
  const prefer = async (apiModelId: string, modelId: string) => {
    if (pending.current) return;
    pending.current = true; setSaving(apiModelId); setError("");
    try { await sdk.models.selectSource(apiModelId, modelId, snapshot.settings.revision); }
    catch (failure) {
      const message = failure instanceof Error ? failure.message : "The provider was not saved. The earlier choice still applies.";
      console.error("Moguri Kupo provider choice:", apiModelId, message); setError(message);
    } finally { pending.current = false; setSaving(null); }
  };
  return <section className="kupo-provider-choices" aria-label="Kupo model providers" aria-busy={saving !== null}>
    <SettingsHelp label="About Kupo model providers" target={<h3>Model and provider</h3>}>These models come from more than one provider. Approving one provider's model below makes Kupo run on exactly that one. For a model you have not approved by name, Kupo uses the provider chosen here. Changing it ends saved approvals, because it changes where chat data is sent.</SettingsHelp>
    {choices.map((choice) => <label className="setting-field" key={choice.apiModelId}>{choice.name}
      <select aria-label={`Kupo provider for ${choice.apiModelId}`} value={choice.preferredModelId} disabled={disabled || saving !== null}
        onChange={(event) => void prefer(choice.apiModelId, event.target.value)}>
        {choice.offerings.map((offering) => <option key={offering.modelId} value={offering.modelId} data-model-id={offering.modelId}>{offering.providerName}</option>)}
      </select></label>)}
    {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}
  </section>;
}
