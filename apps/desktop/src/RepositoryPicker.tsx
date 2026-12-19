import { useSyncExternalStore } from "react";
import type { Session } from "@moguri-dev/sdk";

const chosen = new Map<string, string>(), listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
/** The repository the user picked in this chat, shared by Changes, Files and Terminal until the app closes. Empty until they pick one. */
export function useSessionRepository(session: Session): [string, (repository: string) => void] {
  const value = useSyncExternalStore(subscribe, () => chosen.get(session.id) ?? "");
  return [session.repositories?.some((repository) => repository.projectId === value) ? value : "", (repository) => {
    chosen.set(session.id, repository); for (const listener of listeners) listener();
  }];
}

export function RepositoryPicker({ session, value, change, label }: {
  session: Session; value: string; change: (repository: string) => void; label: string;
}) {
  if (!session.repositories) return null;
  return <label className="setting-field repository-picker">{label} repository
    <select aria-label={`${label} repository`} value={value} onChange={(event) => change(event.target.value)}>
      <option value="">Select a captured repository</option>
      {session.repositories.map((repository) => <option key={repository.projectId} value={repository.projectId}>{repository.name}</option>)}
    </select>
  </label>;
}
