import type { ArtifactFile, ArtifactLibrary } from "@moguri-dev/sdk";

/** A folder or file the library can no longer find on disk; shown on its own row instead of failing the page. */
export interface MissingArtifact { key: string; kind: "folder" | "file"; name: string; path: string; projectId: string | null; sessionId: string | null }

const baseName = (path: string) => path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;

export const missingMessage = (kind: MissingArtifact["kind"]) => kind === "folder"
  ? "This folder no longer exists. It was moved or deleted outside Moguri, so nothing was listed from it."
  : "This file no longer exists. It was moved or deleted outside Moguri.";

export const missingFolders = (libraries: readonly ArtifactLibrary[]): MissingArtifact[] => {
  const found = new Map<string, MissingArtifact>();
  for (const library of libraries) for (const root of library.roots) if (root.status === "missing" && !found.has(root.path))
    found.set(root.path, { key: `missing:${root.path}`, kind: "folder", name: baseName(root.path), path: root.path, projectId: library.projectId, sessionId: root.sessionId });
  return [...found.values()];
};

export const missingFile = (file: ArtifactFile, projectId: string | null): MissingArtifact =>
  ({ key: `missing:${file.path}`, kind: "file", name: baseName(file.path), path: file.path, projectId, sessionId: file.sessionId });

/** Files of sessions that still exist. A deleted session's files are never shown, whatever an older scan returned. */
export const sessionFiles = (library: ArtifactLibrary, sessions: ReadonlySet<string>): ArtifactFile[] =>
  library.files.filter((file) => file.sessionId !== null && sessions.has(file.sessionId));

/** The sentence a bridge call failed with, without Electron's "Error invoking remote method" wrapper. */
export const bridgeMessage = (failure: unknown, fallback: string) => {
  const text = failure instanceof Error ? failure.message.replace(/^Error invoking remote method '[^']*': (?:\w*Error: )?/, "").trim() : "";
  return text || fallback;
};
