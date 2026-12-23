import type { UserSettings } from "@moguri-dev/sdk";

/**
 * Experimental features (D94). One entry here adds a switch to Settings / Experimental, a settings address and a typed id for
 * `isExperimentOn`. Every experiment starts off. An entry is removed when its feature ships or is dropped; a stored flag whose
 * entry is gone is ignored.
 */
export interface Experiment {
  /** Stable id: lowercase words joined by hyphens. Never reuse a removed id for a different feature. */
  id: string;
  /** The switch label, and so the setting's address. */
  title: string;
  /** One sentence: what turning it on changes. */
  description: string;
  /** The service setting that holds the switch, for an experiment the local service has to read. Without it the switch lives in this window's preferences. */
  serviceSetting?: keyof NonNullable<UserSettings["experiments"]>;
}
export const EXPERIMENTS = [{
  id: "single-chat", title: "Single chat", serviceSetting: "singleChat",
  description: "One chat instead of projects and sessions. Moguri picks the project, and agents start there without asking you first; commands still follow your approval settings.",
}] as const satisfies readonly Experiment[];
/** Experiments `isExperimentOn` can answer for. One with a `serviceSetting` is read from the settings instead. */
export type ExperimentId = Exclude<typeof EXPERIMENTS[number], { serviceSetting: string }>["id"];

type Storage = Pick<globalThis.Storage, "getItem" | "setItem">;
const STORAGE_KEY = "moguri.experiments";
const CHANGE_EVENT = "moguri:experiments";
const storageKey = (profileId: string) => `${STORAGE_KEY}.${profileId}`;

/** The experiments this profile turned on, limited to `known` ids. Unreadable or foreign data reads as nothing on. */
export function readExperiments(profileId: string, storage: Storage = localStorage, known: readonly Pick<Experiment, "id">[] = EXPERIMENTS): Set<string> {
  let stored: unknown;
  try { stored = JSON.parse(storage.getItem(storageKey(profileId)) ?? "[]"); }
  catch (error) { console.warn("Saved experimental features could not be read; all are off:", error instanceof Error ? error.message : error); return new Set(); }
  const ids = new Set(known.map((experiment) => experiment.id));
  return new Set(Array.isArray(stored) ? stored.filter((id): id is string => typeof id === "string" && ids.has(id)) : []);
}
/** Saves one switch for this profile. Throws when the id is not registered or the preference store refuses the write. */
export function writeExperiment(profileId: string, id: string, on: boolean, storage: Storage = localStorage, known: readonly Pick<Experiment, "id">[] = EXPERIMENTS): Set<string> {
  if (!known.some((experiment) => experiment.id === id)) throw new Error(`"${id}" is not a registered experimental feature.`);
  const next = readExperiments(profileId, storage, known);
  if (on) next.add(id); else next.delete(id);
  storage.setItem(storageKey(profileId), JSON.stringify([...next].sort()));
  if (typeof window !== "undefined") window.dispatchEvent(new Event(CHANGE_EVENT));
  return next;
}
/** Product code asks here whether an experiment is on for a profile. Off unless the user turned it on in Settings / Experimental. */
export const isExperimentOn = (id: ExperimentId, profileId: string, storage: Storage = localStorage): boolean => readExperiments(profileId, storage).has(id);
/** Calls `listener` when a switch changes in this window. Returns the unsubscribe function. */
export function watchExperiments(listener: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, listener);
  return () => window.removeEventListener(CHANGE_EVENT, listener);
}
