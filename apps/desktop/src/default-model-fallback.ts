import type { Session, Snapshot } from "@moguri-dev/sdk";

export interface DefaultModelFallback { retiredModelId: string; scope: "global" | "profile" | "project"; }

/** The SDK started this chat on the latest chat's model because its saved default is no longer offered. */
export function defaultModelFallback(session: Pick<Session, "defaults" | "controls" | "projectId" | "messages">, snapshot: Pick<Snapshot, "settings" | "projectConfigurations">): DefaultModelFallback | null {
  if (session.defaults?.sources.modelId !== "last-used" || session.messages.length || !session.controls.modelId) return null;
  const project = snapshot.projectConfigurations.find((entry) => entry.projectId === session.projectId)?.values.defaults;
  const { profile, global } = snapshot.settings.values.startup;
  const saved = project && Object.hasOwn(project, "modelId") ? { modelId: project.modelId, scope: "project" as const } :
    Object.hasOwn(profile, "modelId") ? { modelId: profile.modelId, scope: "profile" as const } :
      Object.hasOwn(global, "modelId") ? { modelId: global.modelId, scope: "global" as const } : null;
  return saved?.modelId && saved.modelId !== session.controls.modelId ? { retiredModelId: saved.modelId, scope: saved.scope } : null;
}
