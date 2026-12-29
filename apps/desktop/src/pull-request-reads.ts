import { useCallback, useSyncExternalStore } from "react";
import { sessionPrScope, sessionPullRequest, sessionPullRequestUrl, type PullRequestLink, type Session, type Snapshot } from "@moguri-dev/sdk";
import { newerRead, newestPullRequest } from "./pr-marks.ts";

/** The PR view's own reads by URL. They can be newer than the service's polled observations, which also stop when a project's PR refresh is off. */
export type PullRequestReads = ReadonlyMap<string, PullRequestLink>;
const NONE: PullRequestReads = new Map(), profiles = new Map<string, PullRequestReads>(), listeners = new Set<() => void>();

export const pullRequestReads = (profileId: string): PullRequestReads => profiles.get(profileId) ?? NONE;
export function recordPullRequestRead(profileId: string, link: PullRequestLink): void {
  const reads = pullRequestReads(profileId), known = reads.get(link.url);
  if (known && newestPullRequest(known, link) === known) return;
  profiles.set(profileId, new Map(reads).set(link.url, link));
  for (const listener of listeners) listener();
}
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const usePullRequestReads = (profileId: string): PullRequestReads => useSyncExternalStore(subscribe, useCallback(() => pullRequestReads(profileId), [profileId]));

/** The session and snapshot with each linked PR at its newest known state, so the SDK's own rules decide what the session shows. */
export function withPullRequestReads(session: Session, snapshot: Snapshot, reads: PullRequestReads): { session: Session; snapshot: Snapshot } {
  if (!reads.size) return { session, snapshot };
  const associations = session.prAssociations?.map((value) => {
    const pullRequest = newerRead(value.pullRequest, reads.get(value.scope.url))!;
    return pullRequest === value.pullRequest ? value : { ...value, pullRequest };
  });
  let next = associations?.some((value, index) => value !== session.prAssociations![index]) ? { ...session, prAssociations: associations } : session;
  const url = sessionPullRequestUrl(session, snapshot), read = url ? reads.get(url) : undefined, known = read && sessionPullRequest(session, snapshot);
  const primary = read && newerRead(known, read), scope = primary && primary !== known ? sessionPrScope(session, snapshot) : null;
  if (!primary || !scope) return { session: next, snapshot };
  next = { ...next, prObservation: { version: 1, profileId: snapshot.profileId, sessionId: session.id, scope, pullRequest: primary } };
  // The SDK prefers the state kept on the session's work item, so that one follows the read as well.
  const card = snapshot.issues.findIndex((issue) => issue.id === session.workItemId && issue.projectId === session.projectId && issue.pullRequest?.url === url);
  return { session: next, snapshot: card < 0 ? snapshot : { ...snapshot, issues: snapshot.issues.with(card, { ...snapshot.issues[card]!, pullRequest: primary }) } };
}
