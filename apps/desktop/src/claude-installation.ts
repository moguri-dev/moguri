import { CLAUDE_AGENT_PROVIDER_ID, claudeAgentPinnedModel, claudeModelRefusal, type ClaudeInstallation, type Snapshot } from "@moguri-dev/sdk";

type Provider = Pick<Snapshot, "provider">;
const claudeProvider = (snapshot: Provider) => snapshot.provider.catalogue?.providers.find((provider) => provider.id === CLAUDE_AGENT_PROVIDER_ID);
export const claudeInstallationOf = (snapshot: Provider): ClaudeInstallation | null => claudeProvider(snapshot)?.installation ?? null;

/**
 * What to tell a chat pinned to an exact Claude version that is not offered now, or null. The words follow the service's own
 * `claude_agent_model` refusal, because Send is already off here and the service is never asked.
 */
export function goneClaudeModel(snapshot: Provider, modelId: string | null): string | null {
  const pinned = claudeAgentPinnedModel(modelId), provider = claudeProvider(snapshot);
  if (!pinned || !provider?.enabled || provider.status !== "connected") return null;
  if (snapshot.provider.catalogue!.models.some((entry) => entry.offerings.some((offering) => offering.model.id === modelId))) return null;
  const current = provider.installation?.models === "reported" ?
    snapshot.provider.models.find((model) => model.providerId === CLAUDE_AGENT_PROVIDER_ID && model.resolvedModel === pinned) : undefined;
  return current ? `Claude Code now offers ${pinned} only as ${current.name}, which moves to newer versions by itself. Choose it or another model for this chat. Nothing was started and no other model was used.` :
    claudeModelRefusal(provider.installation, pinned);
}

export const claudeVersionState = ({ outdated, latest }: Pick<ClaudeInstallation, "outdated" | "latest">): string =>
  outdated ? "Outdated" : latest ? "Up to date" : "The newest version is not known";

/** Whether an update is worth offering: a newer version is out, or nobody knows. */
export const claudeUpdateWanted = ({ outdated, latest }: Pick<ClaudeInstallation, "outdated" | "latest">): boolean => outdated || !latest;
