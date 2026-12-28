import { Fragment, type ReactNode } from "react";
import type { ModelInfo, Snapshot } from "@moguri-dev/sdk";
import { MORE_MODELS } from "./GroupedModelList.tsx";
import { modelGroups } from "./model-menu-groups.ts";
import { ModelOption } from "./SelectSearch.tsx";

/**
 * The options of a model dropdown: synthetic models (Kupo) first, then Starred, then every model under its provider (D125).
 * Older versions follow their provider's latest ones in a "More models" group of their own, because a select cannot nest groups.
 * The same model from two providers is two options, one in each provider's group, so the choice names model and provider.
 */
export function ModelChoices({ snapshot, models, label, disabled }: {
  snapshot: Snapshot; models: readonly ModelInfo[]; label?: (model: ModelInfo) => ReactNode; disabled?: (model: ModelInfo) => boolean;
}) {
  const option = (model: ModelInfo) => <ModelOption key={model.id} model={model} disabled={disabled?.(model)}>{label?.(model)}</ModelOption>;
  return <>{models.filter((model) => model.synthetic).map(option)}
    {modelGroups(snapshot, models).map((group) => <Fragment key={group.id}>
      {group.models.length > 0 && <optgroup label={group.name} data-model-group={group.kind}>{group.models.map(option)}</optgroup>}
      {group.older.length > 0 && <optgroup label={`${group.name} / ${MORE_MODELS}`} data-model-group="older">{group.older.map(option)}</optgroup>}
    </Fragment>)}</>;
}
