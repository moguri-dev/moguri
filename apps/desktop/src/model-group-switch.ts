import type { Snapshot } from "@moguri-dev/sdk";

type Preferences = NonNullable<Snapshot["settings"]["values"]["modelPreferences"]>;
/** One model row of a group. `shared` means other providers offer the same model, so only this provider's offering is switched. */
export interface GroupSwitchItem { apiModelId: string; offeringId: string; shared: boolean; on: boolean }
const LIMIT = 1024;

/** The model preferences after turning every row of a group on or off in one change, leaving every other model as it is. */
export function switchModelGroup(preferences: Preferences | undefined, items: readonly GroupSwitchItem[], enabled: boolean): Preferences {
  const current = preferences ?? { disabledProviders: [], disabledModels: [], sources: [] };
  const models = new Set(current.disabledModels), offerings = new Set(current.disabledOfferings ?? []);
  for (const item of items) {
    if (enabled) { models.delete(item.apiModelId); offerings.delete(item.offeringId); }
    else if (item.shared) offerings.add(item.offeringId);
    else models.add(item.apiModelId);
  }
  if (models.size > LIMIT || offerings.size > LIMIT) throw new Error(`At most ${LIMIT} models can be turned off one by one. Turn the whole provider off instead.`);
  return { ...current, disabledModels: [...models], ...(offerings.size || current.disabledOfferings ? { disabledOfferings: [...offerings] } : {}) };
}
