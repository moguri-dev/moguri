import type { ProviderState, SavedModelProblem } from "@moguri-dev/sdk";
import { settingsAddress } from "./settings-links.ts";

/** The settings link to the switch or sign-in that brings a saved model back, or null when no setting does. */
export function savedModelSetting(state: Pick<ProviderState, "catalogue">, problem: SavedModelProblem, modelId: string): { href: string; label: string } | null {
  if (problem.setting === "models") {
    const model = state.catalogue?.models.find((entry) => entry.offerings.some((offering) => offering.model.id === modelId));
    return { href: settingsAddress("providers", model && `Enable model ${model.apiModelId}`), label: "Open model settings" };
  }
  if (problem.setting !== "providers") return null;
  const provider = state.catalogue?.providers.find((entry) => entry.id === problem.providerId);
  return { href: settingsAddress("providers", provider && `Enable provider ${provider.name}`), label: "Open provider settings" };
}
