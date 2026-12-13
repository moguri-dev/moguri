import type { Session } from "@moguri-dev/sdk";

export type AskMoguriStarter = { label: string; prompt: string };
export type AskMoguriStarterGroup = { title: string; starters: AskMoguriStarter[] };

/** D90: the service runs an Ask Moguri chat in its private copy of the bundled docs and code, `<state>/moguri-reference/<VERSION>`. */
export function isAskMoguriSession(session: Pick<Session, "projectId" | "homeRoot">): boolean {
  return !session.projectId && /[\\/]moguri-reference[\\/][^\\/]+[\\/]?$/.test(session.homeRoot?.root ?? "");
}

/** Starters only fill the composer; the user edits and sends them. */
export const askMoguriStarters: AskMoguriStarterGroup[] = [
  { title: "Improve my setup", starters: [
    { label: "Review my defaults", prompt: "Look at how Moguri's composer defaults work (Env, Model, Autonomy, Budget) and suggest settings that fit how I work. Explain each change and where I make it." },
    { label: "Speed up my workflow", prompt: "Which Moguri features (held prompts, automations, saved filters, shortcuts, side chats) would save me the most time day to day? Give me concrete steps to set them up." },
    { label: "Tighten safety", prompt: "Explain how Moguri's permissions, allowed environments and budget caps work, and suggest a safer setup that still lets agents get work done." },
    { label: "Pick models", prompt: "Explain how fixed models and kupo routing differ, and suggest which routing preference to use for coding, review and quick questions." },
  ] },
  { title: "Learn Moguri", starters: [
    { label: "Tour the app", prompt: "Give me a short tour of Moguri's desktop app: the sidebar, dashboard, chat composer and right rail. What should a new user try first?" },
    { label: "Env choices", prompt: "When should I use Local, Sandbox or Remote host for a session? Explain the actual isolation boundary of each." },
    { label: "Worktrees and PRs", prompt: "How does Moguri manage worktrees, branches and pull requests for a session, and what needs my explicit approval?" },
    { label: "Troubleshoot", prompt: "Something isn't working as I expect in Moguri. Ask me what I see, then use the docs and code to find the cause and a fix." },
  ] },
];
