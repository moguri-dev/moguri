import { AGENT_HARNESSES, agentHarnessProduct, type AgentHarness, type Snapshot } from "@moguri-dev/sdk";

export interface SessionAgent { harness: AgentHarness; product: string; modelId: string }

/** The coding agents a new chat can start on now, each with the model it gets: a starred one, else the first the agent offers. */
export function sessionAgents(snapshot: Pick<Snapshot, "provider" | "settings">): SessionAgent[] {
  const starred = new Set(snapshot.settings.values.favoriteModels ?? []);
  return AGENT_HARNESSES.flatMap((harness) => {
    const provider = snapshot.provider.catalogue?.providers.find((entry) => entry.id === harness);
    if (!provider?.enabled || provider.status !== "connected") return [];
    const models = snapshot.provider.models.filter((model) => model.providerId === harness);
    const model = models.find((entry) => starred.has(entry.id)) ?? models.find((entry) => !entry.older) ?? models[0];
    return model ? [{ harness, product: agentHarnessProduct(harness), modelId: model.id }] : [];
  });
}

/** Agents run on this computer only, so a project whose chats start elsewhere gets told why, instead of a chat in another place than its settings say. */
export const sessionAgentFailure = (error: unknown, product: string): unknown =>
  error instanceof Error && "code" in error && error.code === "model_env" ?
    new Error(`${product} runs only in Local, and new chats in this project start in another environment. Change Env in the project's settings, or use New session.`) : error;
