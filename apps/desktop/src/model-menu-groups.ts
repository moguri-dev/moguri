import { searchModels, starredModelGroups, type ModelInfo, type ModelProvider, type Snapshot } from "@moguri-dev/sdk";
import { modelListItems } from "./GroupedModelList.tsx";

/** `starred` holds the profile's starred models and comes first; `provider` groups one provider's models. A starred model is in both. */
export interface ModelMenuGroup { id: string; kind: "starred" | "provider"; name: string; provider: Pick<ModelProvider, "id" | "name" | "scope"> | null; models: ModelInfo[] }
export const STARRED_GROUP_ID = "starred";

/** `searchModels` with the provider names this app shows, so a local endpoint's own name finds its models. */
export function searchListedModels<T extends ModelInfo>(snapshot: Snapshot, models: readonly T[], query: string): T[] {
  const names = new Map(modelListItems(snapshot, [...models]).map((item) => [item.model.id, item.provider?.name ?? null]));
  return searchModels(models, query, (model) => names.get(model.id));
}

/** The provider this app shows for a model, by model ID. */
function shownProviders(snapshot: Snapshot, models: readonly ModelInfo[]) {
  return new Map(modelListItems(snapshot, [...models]).map((item) => [item.model.id, item.provider]));
}

/**
 * Starred models first, then every model under its provider in first-seen order (SDK `starredModelGroups`, D125). The same model
 * from two providers is two models here, one under each provider. Synthetic models (Kupo) are left to the caller.
 */
export function modelGroups(snapshot: Snapshot, models: readonly ModelInfo[]): ModelMenuGroup[] {
  const listed = models.filter((model) => !model.synthetic), providers = shownProviders(snapshot, listed);
  // A Copilot model has no providerId; the shown provider's ID keeps it out of the "no provider" group.
  const keyed = listed.map((model) => ({ model, id: model.id, providerId: providers.get(model.id)?.id ?? model.providerId }));
  const { starred, groups } = starredModelGroups(keyed, snapshot.settings?.values.favoriteModels, (_id, entry) => providers.get(entry.model.id)?.name ?? "Other provider");
  return [...(starred.length ? [{ id: STARRED_GROUP_ID, kind: "starred" as const, name: "Starred", provider: null, models: starred.map((entry) => entry.model) }] : []),
    ...groups.map((group) => ({ id: group.providerId ?? "unknown", kind: "provider" as const, name: group.name, provider: providers.get(group.models[0]!.model.id) ?? null, models: group.models.map((entry) => entry.model) }))];
}

/**
 * The composer model list: Kupo stays on top, then Starred, then every other model under its provider. A query keeps the models
 * `searchModels` finds (name, IDs, provider, AI lab, any word order), best match first inside each group, and drops empty groups.
 */
export function modelMenuGroups(snapshot: Snapshot, models: ModelInfo[], query = ""): { pinned: ModelInfo[]; groups: ModelMenuGroup[] } {
  const found = searchListedModels(snapshot, models, query), rank = new Map(found.map((model, index) => [model.id, index]));
  const groups = modelGroups(snapshot, models).map((group) => ({ ...group,
    models: group.models.filter((model) => rank.has(model.id)).sort((a, b) => rank.get(a.id)! - rank.get(b.id)!) }));
  return { pinned: found.filter((model) => model.synthetic), groups: groups.filter((group) => group.models.length) };
}

/** Collapsed provider groups are a per-profile view preference; storage can be missing or throw, so it never blocks the menu. */
const collapsedKey = (profileId: string) => `moguri.modelMenu.collapsed.${profileId}`;
export function readCollapsedProviders(storage: Pick<Storage, "getItem"> | undefined, profileId: string): string[] {
  try {
    const value: unknown = JSON.parse(storage?.getItem(collapsedKey(profileId)) ?? "[]");
    return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
  } catch { return []; }
}
export function saveCollapsedProviders(storage: Pick<Storage, "setItem"> | undefined, profileId: string, collapsed: string[]): void {
  try { storage?.setItem(collapsedKey(profileId), JSON.stringify(collapsed)); }
  catch (error) { console.warn("The collapsed model providers could not be remembered:", error instanceof Error ? error.message : error); }
}
