import { host } from "./host.ts";
import { DEFAULT_GIT_PUSH_METHOD, GitPushMethodSchema, parse, type GitPushMethod } from "@moguri-dev/sdk";

const labels: Record<GitPushMethod, string> = { ssh: "Git over SSH", https: "Git over HTTPS", gh: "GitHub CLI (gh)" };
const needs: Record<GitPushMethod, string> = {
  ssh: `Uses the SSH keys Git already uses on ${host.thisComputer}.`,
  https: `Uses the credential helper Git already uses on ${host.thisComputer}.`,
  gh: "Pushes over HTTPS with the account you signed in to with gh.",
};

/** How pushes leave this Mac. With `inherited`, the project's own choice can be cleared to follow the global one. */
export function GitPushMethodField({ value, inherited, disabled, onChange }: {
  value: GitPushMethod | undefined; inherited?: GitPushMethod; disabled?: boolean; onChange: (value: GitPushMethod | undefined) => void;
}) {
  const effective = value ?? inherited ?? DEFAULT_GIT_PUSH_METHOD;
  return <><label className="setting-field">Push with<select aria-label={inherited ? "Push method for this project" : "Push method"} value={inherited ? value ?? "" : effective} disabled={disabled}
    onChange={(event) => onChange(event.target.value ? parse(GitPushMethodSchema, event.target.value) : undefined)}>
    {inherited && <option value="">Use default ({labels[inherited]})</option>}
    {(Object.keys(labels) as GitPushMethod[]).map((method) => <option key={method} value={method}>{labels[method]}{!inherited && method === DEFAULT_GIT_PUSH_METHOD ? " (default)" : ""}</option>)}
  </select></label>
    <p className="fine-print">{needs[effective]} If that isn't set up, the push stops and says what is missing.</p></>;
}
