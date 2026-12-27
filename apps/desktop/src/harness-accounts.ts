import { describePlanWindow, planRelevantWindow, type AccountUsageRow, type HarnessAccount, type HarnessSignInState, type LimitAccountAlternative, type PlanSubscription } from "@moguri-dev/sdk";

export const SIGN_IN_LABELS: Record<HarnessSignInState, string> = { signed_in: "Signed in", signed_out: "Not signed in", checking: "Checking the sign-in…", unknown: "Sign-in unknown" };
export const ACCOUNT_SIGN_IN_RULE = "Moguri does not start the sign-in and never reads this account's credentials. Run the command in your own terminal, then refresh.";
export const DEFAULT_ACCOUNT_RULE = "The agent's own usual sign-in. Moguri never moves or removes it.";
export const LIMIT_SWITCH_RULE = "Nothing is switched for you. An account you pick becomes the selected account for new turns of this agent; a model you pick changes this chat only.";

type SignIn = NonNullable<HarnessAccount["signIn"]>;
/** The sign-in command with the variable that points the agent at this account's folder, in the user's own shell syntax. */
export const signInCommandLine = ({ command, variable, directory }: SignIn, windows: boolean): string =>
  windows ? `$env:${variable} = '${directory.replaceAll("'", "''")}'; ${command}` : `${variable}='${directory.replaceAll("'", "'\\''")}' ${command}`;

/** Why this account cannot be selected now, or null. */
export function selectRefusal(account: Pick<HarnessAccount, "active" | "kind" | "signedIn">): string | null {
  if (account.active) return "This account is already selected.";
  if (account.kind === "managed" && account.signedIn !== "signed_in") return "Sign in to this account first.";
  return null;
}

/** Why this account cannot be removed now, or null. */
export function removeRefusal(account: Pick<HarnessAccount, "active" | "kind">): string | null {
  if (account.kind === "default") return DEFAULT_ACCOUNT_RULE;
  if (account.active) return "Select another account before removing this one.";
  return null;
}

type Freshness = Pick<PlanSubscription, "checkedAt" | "readBy">;
/** "Read Mon 10:04 during a turn", or that nothing was read yet. */
export function usageFreshness(usage: Freshness | null, checkedAt: string | null, format: (value: string) => string): string {
  const at = checkedAt ?? usage?.checkedAt ?? null;
  if (!at) return "Not read yet.";
  return `Read ${format(at)}${usage?.readBy === "turn" ? " during a turn" : usage?.readBy === "refresh" ? " on a refresh" : ""}.`;
}

export const usageRowFreshness = (row: Pick<AccountUsageRow, "usage" | "checkedAt">, format: (value: string) => string): string => usageFreshness(row.usage, row.checkedAt, format);

/** The most used plan-wide limit of an account offered at a limit, with its age, or that none was read. */
export function alternativeUsage(alternative: Pick<LimitAccountAlternative, "usage" | "checkedAt">, now: number, format: (value: string) => string): string {
  const relevant = alternative.usage ? planRelevantWindow(alternative.usage, now) : null;
  return `${relevant ? describePlanWindow(relevant.window, now) : "Usage unknown"}. ${usageFreshness(alternative.usage, alternative.checkedAt, format)}`;
}
