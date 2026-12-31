import { useEffect, useRef, useState } from "react";
import { automationGithubEventLabels, type Automation, type AutomationEventSchedule, type AutomationEventSource, type AutomationGithubEvent, type MoguriSdk } from "@moguri-dev/sdk";
import { Alert } from "./Alert.tsx";

export interface TriggerDraft {
  type: AutomationEventSource["type"]; repository: string; events: AutomationGithubEvent[]; branch: string; label: string; author: string; login: string;
  team: string; port: string; secretDigest: string; maxPerHour: string;
}
export const githubEvents = Object.keys(automationGithubEventLabels) as AutomationGithubEvent[];
const PERSON_EVENTS: AutomationGithubEvent[] = ["review_requested", "issue_assigned"];
export const triggerDraft = (schedule?: AutomationEventSchedule): TriggerDraft => {
  const source = schedule?.source, github = source?.type === "github" ? source : undefined, webhook = source?.type === "webhook" ? source : undefined;
  return { type: source?.type ?? "github", repository: github?.repository ?? "", events: github ? [...github.events] : ["check_failed"], branch: github?.branch ?? "", label: github?.label ?? "",
    author: github?.author ?? "", login: github?.login ?? "", team: source?.type === "linear" ? source.team ?? "" : "", port: String(webhook?.port ?? 47_900), secretDigest: webhook?.secretDigest ?? "",
    maxPerHour: String(schedule?.maxPerHour ?? 6) };
};
/** What is saved. A person filter that no chosen event can use is left out, because its field is not shown either. */
export function triggerSchedule(draft: TriggerDraft, timeZone: string): AutomationEventSchedule {
  const filter = <K extends string>(key: K, value: string) => value.trim() ? { [key]: value.trim() } as Record<K, string> : {};
  if (draft.type === "github" && !/^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9_.-]{1,100}$/.test(draft.repository.trim())) throw new Error("Write the repository as owner/name.");
  if (draft.type === "github" && !draft.events.length) throw new Error("Choose at least one event.");
  if (draft.type === "webhook" && !draft.secretDigest) throw new Error("Create the webhook's secret first.");
  const source: AutomationEventSource = draft.type === "linear" ? { type: "linear", events: ["issue_assigned"], ...filter("team", draft.team) } :
    draft.type === "webhook" ? { type: "webhook", port: Number(draft.port), secretDigest: draft.secretDigest } :
      { type: "github", repository: draft.repository.trim(), events: githubEvents.filter((event) => draft.events.includes(event)), ...filter("branch", draft.branch), ...filter("label", draft.label),
        ...filter("author", draft.author), ...(draft.events.some((event) => PERSON_EVENTS.includes(event)) ? filter("login", draft.login) : {}) };
  return { kind: "event", source, maxPerHour: Number(draft.maxPerHour), timeZone };
}

/** The part of the automation form that says which event starts a run. */
export function TriggerFields({ sdk, projectId, draft, change, busy }: {
  sdk: MoguriSdk; projectId: string; draft: TriggerDraft; change: (changes: Partial<TriggerDraft>) => void; busy: boolean;
}) {
  const [error, setError] = useState(""), [secret, setSecret] = useState(""), [copied, setCopied] = useState(false), written = useRef(false);
  written.current = draft.repository !== "";
  useEffect(() => {
    if (!projectId || draft.type !== "github" || draft.repository) return;
    let live = true;
    // Only a suggestion: a project that is not on GitHub leaves the field empty.
    void sdk.github.project({ env: "Local", projectId }).then((project) => { if (live && !written.current) change({ repository: project.repository }); }).catch(() => {});
    return () => { live = false; };
  }, [projectId, draft.type]);
  const text = (label: string, key: "repository" | "branch" | "label" | "author" | "login" | "team", placeholder: string) =>
    <label className="setting-field">{label}<input value={draft[key]} maxLength={key === "branch" ? 255 : 140} placeholder={placeholder} disabled={busy} onChange={(event) => change({ [key]: event.target.value })} /></label>;
  const createSecret = async () => {
    setError(""); setCopied(false);
    try { const made = await sdk.automations.webhookSecret(); setSecret(made.secret); change({ secretDigest: made.digest }); }
    catch (problem) { console.error("Webhook secret:", problem instanceof Error ? problem.message : "failed"); setError("The secret could not be created."); }
  };
  return <>
    <label className="setting-field">Event from<select value={draft.type} disabled={busy} onChange={(event) => change({ type: event.target.value as TriggerDraft["type"] })}>
      <option value="github">GitHub</option><option value="linear">Linear</option><option value="webhook">A program on this computer (webhook)</option></select></label>
    {draft.type === "github" && <>
      {text("Repository", "repository", "owner/name")}
      <div className="automation-events" role="group" aria-label="Start when">{githubEvents.map((event) =>
        <label key={event} className="check-setting"><input type="checkbox" checked={draft.events.includes(event)} disabled={busy}
          onChange={(change_) => change({ events: change_.target.checked ? [...draft.events, event] : draft.events.filter((value) => value !== event) })} />{capital(automationGithubEventLabels[event])}</label>)}</div>
      <details open={Boolean(draft.branch || draft.label || draft.author || draft.login)}><summary>Only for some of them</summary>
        {text("Branch", "branch", "main")}{text("Label", "label", "bug")}{text("Written by", "author", "GitHub user name")}
        {draft.events.some((event) => PERSON_EVENTS.includes(event)) && text("Assigned to, or review asked from", "login", "GitHub user name")}
      </details>
      <p className="fine-print">Moguri looks every 5 minutes with this computer's GitHub account. Turning this on starts nothing for what is already there.</p>
    </>}
    {draft.type === "linear" && <>{text("Team key, or empty for every team", "team", "ENG")}
      <p className="fine-print">Starts when an issue is assigned to the account of your Linear key. Moguri looks every 5 minutes.</p></>}
    {draft.type === "webhook" && <>
      <label className="setting-field">Port<input type="number" min={1024} max={65535} value={draft.port} disabled={busy} onChange={(event) => change({ port: event.target.value })} /></label>
      {secret ? <div className="automation-secret"><label className="setting-field">Secret, shown only now<input readOnly value={secret} onFocus={(event) => event.target.select()} /></label>
        <button type="button" onClick={() => void window.moguri.copyText(secret).then(() => setCopied(true), () => setError("The secret was not copied. Select it and copy it yourself."))}>{copied ? "Copied" : "Copy secret"}</button></div> :
        <div className="button-row"><button type="button" disabled={busy} onClick={() => void createSecret()}>{draft.secretDigest ? "Replace the secret" : "Create the secret"}</button></div>}
      <p className="fine-print">{draft.secretDigest && !secret ? "The saved secret stays in use. Replacing it stops programs that still send the old one." : "Moguri keeps no copy of the secret. The address appears on the automation once it is saved."} Only programs on this computer can call it.</p>
    </>}
    <label className="setting-field">At most, runs an hour<input type="number" min={1} max={30} step={1} value={draft.maxPerHour} disabled={busy} onChange={(event) => change({ maxPerHour: event.target.value })} /></label>
    <p className="fine-print">The first prompt gets the event's details. {"{{url}}"}, {"{{number}}"}, {"{{repository}}"}, {"{{event}}"} and {"{{sha}}"} in it are filled in. More events wait their turn.</p>
    {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}
  </>;
}
const capital = (value: string) => value[0]!.toUpperCase() + value.slice(1);

/** A saved trigger's address and the events that wait, for its card. */
export function TriggerFacts({ sdk, automation }: { sdk: MoguriSdk; automation: Automation }) {
  const url = sdk.automations.webhookUrl(automation.id), waiting = automation.events?.pending ?? [], [copied, setCopied] = useState(false);
  return <>
    {url && <><dt>Address</dt><dd><code>{url}</code> <button type="button" className="quiet" onClick={() => void window.moguri.copyText(url).then(() => setCopied(true), (problem: unknown) => console.error("Copying the webhook address failed:", problem))}>{copied ? "Copied" : "Copy"}</button></dd></>}
    {waiting.length > 0 && <><dt>Waiting</dt><dd>{waiting.length === 1 ? "1 event" : `${waiting.length} events`}: {waiting.slice(0, 3).map((event) => event.number ? `#${event.number} ${event.title}` : event.title || event.kind).join(", ")}{waiting.length > 3 && ", ..."}</dd></>}
  </>;
}
