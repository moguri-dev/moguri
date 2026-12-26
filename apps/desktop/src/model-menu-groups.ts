import { searchModels, type ModelInfo, type ModelProvider, type Snapshot } from "@moguri-dev/sdk";
import { modelListItems } from "./GroupedModelList.tsx";

/** `provider` groups one provider's models. A later kind (starred models) goes before them in the same list. */
export interface ModelMenuGroup { id: string; kind: "provider"; name: string; provider: Pick<ModelProvider, "id" | "name" | "scope"> | null; models: ModelInfo[] }

/** `searchModels` with the provider names this app shows, so a local endpoint's own name finds its models. */
export function searchListedModels<T extends ModelInfo>(snapshot: Snapshot, models: readonly T[], query: string): T[] {
  const names = new Map(modelListItems(snapshot, [...models]).map((item) => [item.model.id, item.provider?.name ?? null]));
  return searchModels(models, query, (model) => names.get(model.id));
}

function providerGroups(snapshot: Snapshot, models: ModelInfo[]): ModelMenuGroup[] {
  const groups = new Map<string, ModelMenuGroup>();
  for (const item of modelListItems(snapshot, models)) {
    const id = item.provider?.id ?? "unknown";
    const group = groups.get(id) ?? { id, kind: "provider", name: item.provider?.name ?? "Other provider", provider: item.provider, models: [] };
    group.models.push(item.model); groups.set(id, group);
  }
  return [...groups.values()];
}

/**
 * The composer model list: Kupo stays on top, every other model sits under its provider in first-seen order. A query keeps the
 * models `searchModels` finds (name, IDs, provider, AI lab, any word order), best match first inside each group, and drops empty groups.
 */
export function modelMenuGroups(snapshot: Snapshot, models: ModelInfo[], query = ""): { pinned: ModelInfo[]; groups: ModelMenuGroup[] } {
  const found = searchListedModels(snapshot, models, query), rank = new Map(found.map((model, index) => [model.id, index]));
  const groups = providerGroups(snapshot, models.filter((model) => !model.synthetic)).map((group) => ({ ...group,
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
