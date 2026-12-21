import type { GithubScope, Session, Snapshot } from "@moguri-dev/sdk";

/** The project and worktree a chat's Git and GitHub work uses. A group chat has none until one of its repositories is named. */
export function sessionRepositoryBinding(session: Session, repository?: string): { projectId: string; workspaceId: string | null } | null {
  if (!session.repositories) return session.projectId ? { projectId: session.projectId, workspaceId: session.workspaceId ?? null } : null;
  const member = session.repositories.find((value) => value.projectId === repository);
  return member?.workspaceId ? { projectId: member.projectId, workspaceId: member.workspaceId } : null;
}
/** The exact Local project scope a session's GitHub reads and writes use, or null when the session has no Local project. */
export function sessionGithubScope(session: Session, repository?: string): GithubScope | null {
  const binding = sessionRepositoryBinding(session, repository);
  return binding && session.controls.env === "Local" ? { env: "Local", projectId: binding.projectId,
    sessionId: session.id, ...(binding.workspaceId ? { workspaceId: binding.workspaceId } : {}) } : null;
}
/** Whether the user may start GitHub writes from this chat: a Local agent session that is not read-only or archived. */
export function sessionGithubWritable(session: Session, snapshot: Snapshot): boolean {
  return Boolean((session.projectId || session.repositories) && session.controls.env === "Local" && snapshot.policy.allowedEnvs.includes("Local") &&
    session.kind === "agent" && session.mode === "agent" && session.pendingMode !== "read-only" && session.status !== "archived");
}
