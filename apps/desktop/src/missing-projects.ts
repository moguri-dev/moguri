import { useEffect, useRef, useState } from "react";
import { runningSessions, type MoguriSdk, type Snapshot, type WorkspaceFolderObservation } from "@moguri-dev/sdk";

const POLL_MS = 30_000;
const AUTO_REMOVE_KEY = "moguri.projects.autoRemoveMissing";
const AUTO_REMOVE_EVENT = "moguri:auto-remove-missing";

/** Project IDs whose folder the latest workspace-folder checks could not find, limited to projects still in the snapshot. */
export function missingProjectIds(observations: readonly Pick<WorkspaceFolderObservation, "missing">[], projects: readonly { id: string }[]): Set<string> {
  const known = new Set(projects.map((project) => project.id));
  return new Set(observations.flatMap((entry) => entry.missing).filter((id) => known.has(id)));
}

type Storage = Pick<globalThis.Storage, "getItem" | "setItem">;
const autoRemoveKey = (profileId: string) => `${AUTO_REMOVE_KEY}.${profileId}`;
export const readAutoRemoveMissing = (profileId: string, storage: Storage = localStorage) => storage.getItem(autoRemoveKey(profileId)) === "true";
export const writeAutoRemoveMissing = (profileId: string, value: boolean, storage: Storage = localStorage) => storage.setItem(autoRemoveKey(profileId), String(value));
/** Saves the choice and tells every open view of it. */
export const saveAutoRemoveMissing = (profileId: string, value: boolean) => { writeAutoRemoveMissing(profileId, value); window.dispatchEvent(new Event(AUTO_REMOVE_EVENT)); };

export type MissingRemoval = { outcome: "removed" } | { outcome: "skipped"; reason: string };

/**
 * Removes one project whose folder is gone. Independent documents are kept as profile documents; chats with running
 * work are only stopped when the user asked for this exact removal (`stopRunning`), never by automatic cleanup.
 */
export async function removeMissingProject(sdk: MoguriSdk, snapshot: Snapshot, projectId: string, stopRunning: boolean): Promise<MissingRemoval> {
  const ids = snapshot.sessions.filter((session) => session.projectId === projectId).map((session) => session.id);
  const running = runningSessions(snapshot.sessions, snapshot.jobs, ids);
  if (running.length && !stopRunning) return { outcome: "skipped", reason: "It still has running work." };
  const [{ configuration }, { preview }] = await Promise.all([sdk.projects.configuration(projectId), sdk.artifacts.projectPreview(projectId)]);
  const artifacts = preview.artifacts.length ? { action: "retain" as const, expectedDigest: preview.digest } : undefined;
  await sdk.projects.remove(projectId, true, configuration.revision, artifacts, running.length ? { confirmRunning: true } : {});
  return { outcome: "removed" };
}

/**
 * Latest folder checks' missing projects for this profile. When the user turned on automatic removal, each newly
 * missing idle project is removed once (documents kept); failures are reported and not retried until the setting changes.
 * Only one mounted owner (the navigation) passes `runAutomatic`; other views only read the list.
 */
export function useMissingProjects(sdk: MoguriSdk, snapshot: Snapshot, runAutomatic = true): { missing: Set<string>; autoRemove: boolean; setAutoRemove: (value: boolean) => void; notice: string } {
  const [observations, setObservations] = useState<WorkspaceFolderObservation[]>([]);
  const [autoRemove, setAutoRemoveState] = useState(() => readAutoRemoveMissing(sdk.profileId));
  const [notice, setNotice] = useState("");
  const attempted = useRef(new Set<string>()), latest = useRef(snapshot); latest.current = snapshot;
  const folderKey = JSON.stringify([sdk.profileId, snapshot.workspaceFolders.map((folder) => [folder.id, folder.revision]), snapshot.projects.length]);
  useEffect(() => {
    const sync = () => { setAutoRemoveState(readAutoRemoveMissing(sdk.profileId)); attempted.current.clear(); };
    sync();
    window.addEventListener(AUTO_REMOVE_EVENT, sync);
    return () => window.removeEventListener(AUTO_REMOVE_EVENT, sync);
  }, [sdk.profileId]);
  useEffect(() => {
    let current = true;
    const load = () => {
      if (!latest.current.workspaceFolders.length) { setObservations([]); return; }
      void sdk.projects.folders.status().then((value) => { if (current) setObservations(value.folders); })
        .catch((error: unknown) => console.warn("Workspace folder status is unavailable:", error instanceof Error ? error.message : error));
    };
    load();
    const timer = setInterval(load, POLL_MS);
    return () => { current = false; clearInterval(timer); };
  }, [sdk, folderKey]);
  const missing = missingProjectIds(observations, snapshot.projects);
  const missingKey = [...missing].sort().join(",");
  useEffect(() => {
    if (!runAutomatic || !autoRemove || !missingKey) return;
    const targets = missingKey.split(",").filter((id) => !attempted.current.has(id));
    if (!targets.length) return;
    for (const id of targets) attempted.current.add(id);
    void (async () => {
      const removed: string[] = [], kept: string[] = [];
      for (const id of targets) {
        const name = latest.current.projects.find((project) => project.id === id)?.name ?? id;
        try {
          const result = await removeMissingProject(sdk, latest.current, id, false);
          if (result.outcome === "removed") removed.push(name); else kept.push(`${name} (${result.reason})`);
        } catch (error) { kept.push(`${name} (${error instanceof Error ? error.message : "removal failed"})`); }
      }
      setNotice([removed.length ? `Removed ${removed.length} project${removed.length === 1 ? "" : "s"} whose folder is gone: ${removed.join(", ")}. Their documents were kept.` : "",
        kept.length ? `Kept: ${kept.join("; ")}.` : ""].filter(Boolean).join(" "));
    })();
  }, [sdk, runAutomatic, autoRemove, missingKey]);
  const setAutoRemove = (value: boolean) => saveAutoRemoveMissing(sdk.profileId, value);
  return { missing, autoRemove, setAutoRemove, notice };
}
