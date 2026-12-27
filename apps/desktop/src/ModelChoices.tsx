import type { ReactNode } from "react";
import type { ModelInfo, Snapshot } from "@moguri-dev/sdk";
import { modelGroups } from "./model-menu-groups.ts";
import { ModelOption } from "./SelectSearch.tsx";

/**
 * The options of a model dropdown: synthetic models (Kupo) first, then Starred, then every model under its provider (D125).
 * The same model from two providers is two options, one in each provider's group, so the choice names model and provider.
 */
export function ModelChoices({ snapshot, models, label, disabled }: {
  snapshot: Snapshot; models: readonly ModelInfo[]; label?: (model: ModelInfo) => ReactNode; disabled?: (model: ModelInfo) => boolean;
}) {
  const option = (model: ModelInfo) => <ModelOption key={model.id} model={model} disabled={disabled?.(model)}>{label?.(model)}</ModelOption>;
  return <>{models.filter((model) => model.synthetic).map(option)}
    {modelGroups(snapshot, models).map((group) => <optgroup key={group.id} label={group.name} data-model-group={group.kind}>{group.models.map(option)}</optgroup>)}</>;
}
