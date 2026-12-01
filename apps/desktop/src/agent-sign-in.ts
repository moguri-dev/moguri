import { useEffect, useRef } from "react";
import type { ModelProvider, MoguriSdk, Snapshot } from "@moguri-dev/sdk";

/** Minimum gap between automatic checks, so focus changes and menu opens never flood provider discovery. */
export const AGENT_SIGN_IN_RECHECK_MS = 15_000;

/**
 * Enabled agent harnesses whose last probe found no usable sign-in or executable. The service already re-probes when their
 * settings change; it cannot see a sign-in made in a terminal, so the desktop asks for one refresh when the user comes back.
 */
export function signedOutAgentHarnesses(snapshot: Snapshot | null | undefined): ModelProvider[] {
  return snapshot?.provider.catalogue?.providers.filter((provider) => provider.scope === "agent" && provider.enabled &&
    (provider.status === "disconnected" || provider.status === "error") && Boolean(provider.diagnostic)) ?? [];
}

const recheck = new WeakMap<MoguriSdk, { last: number; running: boolean }>();

/** Refreshes model availability once when an enabled harness is signed out. Returns whether a refresh started. */
export function recheckAgentSignIn(sdk: MoguriSdk, reason: string, now = Date.now()): boolean {
  if (!signedOutAgentHarnesses(sdk.getState().snapshot).length) return false;
  const state = recheck.get(sdk) ?? { last: -Infinity, running: false };
  if (state.running || now - state.last < AGENT_SIGN_IN_RECHECK_MS) return false;
  state.last = now; state.running = true; recheck.set(sdk, state);
  void sdk.models.refresh().catch((error: unknown) => {
    console.error(`Automatic agent sign-in check (${reason}) failed:`, error instanceof Error ? error.message : error);
  }).finally(() => { state.running = false; });
  return true;
}

/** Rechecks signed-out agent harnesses when the window regains focus, for example after `claude auth login` in a terminal. */
export function useAgentSignInRecheck(sdk: MoguriSdk): void {
  const latest = useRef(sdk);
  latest.current = sdk;
  useEffect(() => {
    const focused = () => { recheckAgentSignIn(latest.current, "window focus"); };
    const visible = () => { if (document.visibilityState === "visible") recheckAgentSignIn(latest.current, "window shown"); };
    window.addEventListener("focus", focused); document.addEventListener("visibilitychange", visible);
    return () => { window.removeEventListener("focus", focused); document.removeEventListener("visibilitychange", visible); };
  }, []);
}
