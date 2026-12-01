import type { ModelInfo, ModelProvider, Snapshot } from "@moguri-dev/sdk";
import { modelListItems } from "./GroupedModelList.tsx";

export interface ModelMenuGroup { id: string; name: string; provider: Pick<ModelProvider, "id" | "name" | "scope"> | null; models: ModelInfo[] }

/** The composer model list: Kupo stays on top, every other model sits under its provider in first-seen order. */
export function modelMenuGroups(snapshot: Snapshot, models: ModelInfo[]): { pinned: ModelInfo[]; groups: ModelMenuGroup[] } {
  const pinned = models.filter((model) => model.synthetic), groups = new Map<string, ModelMenuGroup>();
  for (const item of modelListItems(snapshot, models.filter((model) => !model.synthetic))) {
    const id = item.provider?.id ?? "unknown";
    const group = groups.get(id) ?? { id, name: item.provider?.name ?? "Other provider", provider: item.provider, models: [] };
    group.models.push(item.model); groups.set(id, group);
  }
  return { pinned, groups: [...groups.values()] };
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
