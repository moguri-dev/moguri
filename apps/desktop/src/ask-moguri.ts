export type AskMoguriStarter = { label: string; prompt: string };
export type AskMoguriStarterGroup = { title: string; starters: AskMoguriStarter[] };

/** Starters only fill the composer; the user edits and sends them. */
export const askMoguriStarters: AskMoguriStarterGroup[] = [
  { title: "Fix a problem", starters: [
    { label: "Find out what's wrong", prompt: "Something isn't working as I expect in Moguri. Check the diagnostics, ask me what I see, then find the cause in the docs and code and tell me how to fix it." },
    { label: "Report a bug", prompt: "I think I found a bug in Moguri. Ask me what happened and what I expected, check the diagnostics and the code, and draft a report I can edit before I open it on GitHub." },
  ] },
  { title: "Improve my setup", starters: [
    { label: "Review my setup", prompt: "Check the setup section of the diagnostics and tell me what I haven't set up yet that would help me, such as guidance, memory, skills, budgets or automations. Explain each change and where I make it." },
    { label: "Speed up my workflow", prompt: "Which Moguri features (held prompts, automations, saved filters, shortcuts, side chats) would save me the most time day to day? Give me concrete steps to set them up." },
    { label: "Tighten safety", prompt: "Explain how Moguri's permissions, allowed environments and budget caps work, and suggest a safer setup that still lets agents get work done." },
    { label: "Pick models", prompt: "Explain how fixed models and kupo routing differ, and suggest which routing preference to use for coding, review and quick questions." },
  ] },
  { title: "Learn Moguri", starters: [
    { label: "Tour the app", prompt: "Give me a short tour of Moguri's desktop app: the sidebar, dashboard, chat composer and right rail. What should a new user try first?" },
    { label: "Env choices", prompt: "When should I use Local, Sandbox or Remote host for a session? Explain the actual isolation boundary of each." },
    { label: "Worktrees and PRs", prompt: "How does Moguri manage worktrees, branches and pull requests for a session, and what needs my explicit approval?" },
  ] },
];
