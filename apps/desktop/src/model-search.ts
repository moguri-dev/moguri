import type { Snapshot } from "@moguri-dev/sdk";
import { searchListedModels } from "./model-menu-groups.ts";

let current: Snapshot | null = null;
/** The snapshot whose models searchable selects look up; null while none is loaded. */
export function setSearchableModels(snapshot: Snapshot | null): void { current = snapshot; }

/** The model IDs among `ids` that the shared model search finds for a query (name, IDs, provider, AI lab, any word order). */
export function searchModelIds(ids: readonly string[], query: string): Set<string> {
  if (!current || !ids.length) return new Set();
  const wanted = new Set(ids);
  return new Set(searchListedModels(current, current.provider.models.filter((model) => wanted.has(model.id)), query).map((model) => model.id));
}
