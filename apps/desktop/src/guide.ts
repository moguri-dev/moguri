import { isAskMoguriSession, type Session, type Snapshot } from "@moguri-dev/sdk";

/** How much the user has worked with coding agents. The lowest level assumes an AI assistant in an editor, nothing more. */
export const GUIDE_LEVELS = [
  { id: "ide", label: "AI in my editor", detail: "Completions or a chat panel, such as an editor extension." },
  { id: "cli", label: "A coding agent in the terminal", detail: "You typed prompts into a command-line agent." },
  { id: "desktop", label: "A desktop app for coding agents", detail: "You ran agents side by side in an app like this one." },
] as const;
export type GuideLevel = typeof GUIDE_LEVELS[number]["id"];
const isLevel = (value: unknown): value is GuideLevel => GUIDE_LEVELS.some((level) => level.id === value);

export interface GuideState {
  level: GuideLevel | null;
  /** The step is kept by id, so a tour left halfway survives a restart and a change of its steps. */
  tour: { status: "active" | "left" | "finished"; step: string; /** The project added during the tour. */ projectId?: string } | null;
  hints: boolean;
  seen: string[];
  lastHintAt: number;
}
const EMPTY: GuideState = { level: null, tour: null, hints: true, seen: [], lastHintAt: 0 };
const GUIDE_EVENT = "moguri:guide";
type Store = Pick<globalThis.Storage, "getItem" | "setItem">;
const guideKey = (profileId: string) => `moguri.guide.${profileId}`;

/** Damaged or missing data reads as a fresh start, never as an error in front of the app. */
export function parseGuide(raw: string | null): GuideState {
  try {
    const value = JSON.parse(raw ?? "null") as Partial<Record<keyof GuideState, unknown>> | null;
    if (!value || typeof value !== "object") return EMPTY;
    const tour = value.tour as Partial<Record<"status" | "step" | "projectId", unknown>> | null | undefined;
    return {
      level: isLevel(value.level) ? value.level : null,
      tour: tour && typeof tour.step === "string" && (tour.status === "active" || tour.status === "left" || tour.status === "finished") ?
        { status: tour.status, step: tour.step, ...(typeof tour.projectId === "string" ? { projectId: tour.projectId } : {}) } : null,
      hints: value.hints !== false,
      seen: Array.isArray(value.seen) ? value.seen.filter((id): id is string => typeof id === "string") : [],
      lastHintAt: typeof value.lastHintAt === "number" && Number.isFinite(value.lastHintAt) ? value.lastHintAt : 0,
    };
  } catch { return EMPTY; }
}
export const guideRaw = (profileId: string, storage: Store = localStorage): string | null => storage.getItem(guideKey(profileId));
export const readGuide = (profileId: string, storage: Store = localStorage): GuideState => parseGuide(guideRaw(profileId, storage));
export function saveGuide(profileId: string, change: Partial<GuideState>, storage: Store = localStorage): void {
  storage.setItem(guideKey(profileId), JSON.stringify({ ...readGuide(profileId, storage), ...change }));
  if (typeof window !== "undefined") window.dispatchEvent(new Event(GUIDE_EVENT));
}
export function watchGuide(changed: () => void): () => void {
  window.addEventListener(GUIDE_EVENT, changed);
  return () => window.removeEventListener(GUIDE_EVENT, changed);
}

/** What the tour asks the user to do themselves. Only the workspace's real state completes a task. */
export type GuideTask = "provider" | "chat" | "project" | "project-chat";
const ownChat = (session: Session) => session.status !== "archived" && session.kind === "agent" && !session.parentSessionId && !isAskMoguriSession(session);
const started = (session: Session) => Boolean(session.turnId) || session.messages.some((message) => message.role === "user");
const freeChat = (session: Session) => ownChat(session) && !session.projectId && !session.repositories;
const projectChat = (session: Session) => ownChat(session) && Boolean(session.projectId);
/** What completes a task, by id. A new entry means the user just did it, also when they had done it before. */
export function taskResults(task: GuideTask, snapshot: Snapshot): string[] {
  const ids = (matches: (session: Session) => boolean) => snapshot.sessions.filter((session) => matches(session) && started(session)).map((session) => session.id);
  switch (task) {
    case "provider": return snapshot.provider.status === "connected" && snapshot.provider.models.some((model) => !model.synthetic) ? ["provider"] : [];
    case "chat": return ids(freeChat);
    case "project": return snapshot.projects.map((project) => project.id);
    case "project-chat": return ids(projectChat);
  }
}
export const taskDone = (task: GuideTask, snapshot: Snapshot): boolean => taskResults(task, snapshot).length > 0;

export interface TourStep {
  id: string;
  title: string;
  body: string;
  /** What the user already knows this as, for example a command-line flag. */
  known?: string;
  /** Tried in order: the first one on screen is outlined. */
  target?: string[];
  /** The view the step needs. "chat" opens an Ask Moguri chat when no chat is open, so the composer has something to point at. */
  view?: "chat" | "providers";
  task?: GuideTask;
}

const control = (name: string) => `.main-pane [data-composer-control="${name}"]`, panel = (name: string) => `.panel-rail [data-sidebar-panel="${name}"]`;
const resource = (name: string) => `.global-navigation [aria-label="${name}"]`;
const NEW = ".start-trigger", NEW_CHAT = '.general-chats [aria-label="New chat"]', SEND = ".main-pane .composer-send", ASK = '.profile-actions [aria-label="ask Moguri"]', COMPOSER = ".main-pane .composer", RAIL = ".panel-rail";

const ask: TourStep = { id: "ask", title: "Not sure? Ask Moguri", target: [ASK],
  body: "This button opens a chat that knows how Moguri works. Ask it anything, in your own words, whenever you have a doubt. It needs a connected model, which you'll set up at the end of this tour." };

const showing: Record<GuideLevel, TourStep[]> = {
  ide: [
    ask,
    { id: "chats", title: "Each chat is its own assistant", target: [".nav-scroll"],
      body: "Your editor has one chat panel. Here you can have many chats, each with its own task, and they keep working while you look at something else." },
    { id: "composer", title: "Describe the result you want", view: "chat", target: [COMPOSER],
      body: "Write what should change and why, like you would to a colleague. An agent reads files, edits them and runs commands to get there, so you don't have to point at each line." },
    { id: "autonomy", title: "You decide what it may do alone", view: "chat", target: [control("autonomy")],
      body: "It starts on Manual: the agent asks before it uses a tool, unless you've allowed that before. Stay there until you're comfortable." },
    { id: "review", title: "Check the work here", view: "chat", target: [panel("Code change"), RAIL],
      body: "These icons open panels beside the chat. In a project chat, Code change shows every line the agent touched, so you can review it before you keep it." },
    { id: "inbox", title: "What needs you", target: [resource("Inbox")],
      body: "When a chat has a question, needs your approval or finishes, it shows up in the Inbox. You don't have to watch chats work." },
  ],
  cli: [
    { id: "chats", title: "Your sessions, side by side", target: [".nav-scroll"], known: "A terminal tab per agent, and your agent's resume list",
      body: "Every chat stays here with its history. Click one to pick it up again; others keep running." },
    { id: "composer", title: "The prompt line", view: "chat", target: [COMPOSER], known: "The input of your command-line agent",
      body: "Type / for commands and skills. Start a line with ! to run it in the chat's terminal, without a model call. & attaches project files and # attaches GitHub items." },
    { id: "model", title: "Model and thinking effort", view: "chat", target: [control("model")], known: "/model",
      body: "Switch model per chat. Kupo is the option that picks one for you, among the models you approve." },
    { id: "autonomy", title: "Autonomy level", view: "chat", target: [control("autonomy")], known: "Permission modes and skip-permissions flags",
      body: "Manual asks before tools run. Autonomous approves them for you, and your deny rules still apply. Change it per chat." },
    { id: "env", title: "Where commands run", view: "chat", target: [control("env")], known: "Your shell, a container or an SSH session",
      body: "Local runs on this computer, without a sandbox. Sandbox and Remote host run elsewhere, once you've set them up." },
    { id: "panels", title: "Terminal, diff and plan", view: "chat", target: [RAIL], known: "A second terminal, git diff and git log",
      body: "Each chat has its own panels. Terminal is a real shell. Project chats add Files and Code change, with the diff and its pull request." },
    { id: "capabilities", title: "Skills, MCP servers and custom agents", target: [resource("Capabilities")], known: "Your agent's config folder",
      body: "Manage them here instead of editing files. Moguri also reads a project's AGENTS.md." },
    { ...ask, known: "Your agent's /help" },
  ],
  desktop: [
    { id: "chats", title: "Projects and chats", target: [".nav-scroll"],
      body: "Projects and chats are where you'd expect them. A chat in a Git project works in its own worktree by default, so several can change the same repository at once." },
    { id: "model", title: "Any provider, or let Kupo choose", view: "chat", target: [control("model")],
      body: "One app for subscriptions, API keys, local models and the command-line agents you've installed. Kupo picks a model per prompt, among the ones you approve." },
    { id: "env", title: "Local, Sandbox or Remote host", view: "chat", target: [control("env")],
      body: "The place a chat runs is a setting of the chat. Local has no sandbox. If the place you chose isn't ready, Moguri never falls back to Local." },
    { id: "autonomy", title: "Permissions", view: "chat", target: [control("autonomy")],
      body: "Permission modes are called autonomy levels here: Manual, Guided, Autonomous and Autopilot. Firm rules live in Settings, under Guardrails." },
    { id: "budget", title: "Budgets per chat", view: "chat", target: [control("budget")],
      body: "See what a chat used and set a cap in tokens or dollars. New chats are unlimited until you set one." },
    { id: "panels", title: "Diff, terminal, browser and plan", view: "chat", target: [RAIL],
      body: "The usual tools sit on this rail. In a project chat, Code change also has the pull request, its checks and its review comments." },
    { id: "inbox", title: "One Inbox for every chat", target: [resource("Inbox")],
      body: "Questions, approvals, failures and pull requests ready to merge arrive here. Reply and move to the next one, or snooze it." },
    { id: "automations", title: "Work that starts by itself", target: [resource("Automations")],
      body: "Run a prompt on a schedule. Skills, MCP servers and custom agents are next door, under Capabilities." },
    ask,
  ],
};

const doing: TourStep[] = [
  { id: "do-provider", title: "Connect a model provider", view: "providers", task: "provider", target: ["#settings-section-providers .provider-list"],
    body: "Your turn. Choose a provider you already have and connect it. Moguri continues as soon as a model is ready." },
  { id: "do-chat", title: "Start a free chat", task: "chat", target: [NEW_CHAT, NEW],
    body: "Choose + beside Chats. The new chat belongs to no project, which suits questions and quick ideas." },
  { id: "do-project", title: "Add a project", task: "project", target: [NEW],
    body: "A project gives chats a codebase to work in. Import a folder from this computer here, or choose New to clone a repository." },
  { id: "do-project-chat", title: "Start a chat in your project", task: "project-chat", target: [NEW],
    body: "Choose New, then pick your project." },
  { id: "end", title: "You're ready", target: [ASK],
    body: "Whenever you have a doubt, ask Moguri here. You'll also see a short hint now and then; turn them off on any hint or in Settings, under General." },
];
/** Every tour ends with the same tasks, whatever the level: a provider, a free chat, a project and a chat in it. */
export const tourSteps = (level: GuideLevel): TourStep[] => [...showing[level], ...doing];

/** What a step asks for right now. A chat task goes from opening the chat to choosing a model to sending its first prompt. */
export interface TourMoment {
  title: string; body: string; target: string[];
  /** A second, smaller outline: the button inside the outlined area. */
  button?: string;
  /** Keep the card clear of this instead of the target. */
  clear?: string;
  /** A first prompt for the open chat, written only into an empty message box. */
  draft?: string;
}
const FIRST_PROMPTS = { chat: "What can Moguri do?", "project-chat": "Explain how this project is organized." };
/** The project the last task is about: the one added during the tour, otherwise the newest. */
export const tourProject = (snapshot: Snapshot, projectId?: string) => snapshot.projects.find((project) => project.id === projectId) ?? snapshot.projects.at(-1);

export function tourMoment(step: TourStep, snapshot: Snapshot, session: Session | undefined, projectId?: string): TourMoment {
  const { title, body, target = [], task } = step;
  if (task !== "chat" && task !== "project-chat") return { title, body, target };
  if (session && !started(session) && (task === "chat" ? freeChat(session) : projectChat(session))) {
    const draft = FIRST_PROMPTS[task];
    const { models } = snapshot.provider, chosen = models.find((model) => model.id === session.controls.modelId);
    // Kupo is always listed, but it needs a real model to pick from.
    if (!chosen || chosen.synthetic && !models.some((model) => !model.synthetic))
      return { title: "Choose a model", target: [control("model")], clear: COMPOSER, draft, body: "This chat needs a model before it can answer. Pick one here. No models in the list? Go back and connect a provider, or skip this step." };
    return { title: "Send your first prompt", target: [SEND], clear: COMPOSER, draft, body: "The chat is open and a first question is ready in the message box. Choose the send button to ask it, or write your own first." };
  }
  const project = task === "project-chat" ? tourProject(snapshot, projectId) : undefined;
  if (!project) return { title, body, target };
  const row = `.project-group[data-project-id=${JSON.stringify(project.id)}] > .project-row`;
  return { title, target: [row, ...target], button: `${row} > .project-new-session`, body: `Your project "${project.name}" is in the sidebar. Choose + beside it, then New session. If you don't see it there, choose New and pick it from the list.` };
}

/** The step to show for a saved id. A step a newer version dropped restarts the tour. */
export const tourIndex = (steps: readonly TourStep[], id: string): number => Math.max(0, steps.findIndex((step) => step.id === id));

export type HintAction = "tour" | "ask" | "commands" | "inbox" | "automations" | "capabilities" | "budgets" | "guardrails" | "side-chat" | "code-change";
export interface Hint { id: string; title: string; text: string; action?: { label: string; open: HintAction } }
interface HintContext { snapshot: Snapshot; session: Session | undefined; guide: GuideState; keys: { commands: string; hold: string } }
export const HINT_INTERVAL_MS = 10 * 60_000;

interface HintRule { id: string; title: string; when: (context: HintContext) => boolean; text: (context: HintContext) => string; action?: Hint["action"] }
const chats = ({ snapshot }: HintContext) => snapshot.sessions.filter(ownChat).length;
const inProject = ({ session }: HintContext) => Boolean(session?.projectId && started(session));
const askAction = { label: "Ask Moguri", open: "ask" } as const;
/** In order of relevance: what fits this moment first, then what fits how much the workspace has been used. */
const rules: HintRule[] = [
  { id: "failed", title: "Not sure what went wrong?", when: ({ session }) => session?.status === "failed", action: askAction, text: () => "When a chat fails and the reason isn't clear, Ask Moguri can read the diagnostics and explain it." },
  { id: "approvals", title: "Fewer approvals", when: ({ session }) => Boolean(session?.pendingApproval), action: { label: "Open Guardrails", open: "guardrails" },
    text: () => "Approving the same thing often? Allow exact commands in Guardrails, or change this chat's autonomy level in the message box." },
  { id: "hold", title: "Line up the next prompt", when: ({ session }) => Boolean(session?.turnId), text: ({ keys }) => `The agent is busy, but you can line up the next prompt: write it and press ${keys.hold}.` },
  { id: "resume-tour", title: "Your tour is waiting", when: ({ guide }) => guide.tour?.status === "left", action: { label: "Continue the tour", open: "tour" }, text: () => "You left the tour halfway. It continues where you stopped." },
  { id: "take-tour", title: "New here?", when: ({ guide }) => !guide.tour, action: { label: "Take the tour", open: "tour" }, text: () => "Moguri has a short tour that matches your experience with coding agents." },
  { id: "ask", title: "Have a doubt about Moguri?", when: () => true, action: askAction, text: () => "Ask Moguri knows its docs and code, and can check your setup." },
  { id: "review", title: "See what changed", when: (context) => inProject(context) && !context.session!.turnId, action: { label: "Open Code change", open: "code-change" }, text: () => "Code change shows this chat's edits next to the conversation, and its pull request once there is one." },
  { id: "side-chat", title: "Ask on the side", when: inProject, action: { label: "Open Side chat", open: "side-chat" }, text: () => "Want to ask something without disturbing the agent? A side chat knows this conversation and never edits files." },
  { id: "commands", title: "Get around faster", when: (context) => chats(context) >= 2, action: { label: "Show commands", open: "commands" }, text: ({ keys }) => `${keys.commands} opens the command list, a quick way to get around.` },
  { id: "inbox", title: "Answer from one place", when: (context) => chats(context) >= 3, action: { label: "Open Inbox", open: "inbox" }, text: () => "With several chats going, answer them from the Inbox. After each reply it moves to the next." },
  { id: "capabilities", title: "Stop repeating yourself", when: (context) => chats(context) >= 3, action: { label: "Open Capabilities", open: "capabilities" }, text: () => "Do you repeat the same instructions? Save them as a skill and type / to use it." },
  { id: "budgets", title: "Keep spending in check", when: (context) => chats(context) >= 4, action: { label: "Open Budgets", open: "budgets" }, text: () => "You can cap what a chat spends, in tokens or dollars." },
  { id: "automations", title: "Put it on a schedule", when: (context) => chats(context) >= 5, action: { label: "Open Automations", open: "automations" }, text: () => "A prompt you send every day can run on a schedule." },
];

/** The next hint, or null. Hints are spaced out and each is shown once; the running tour keeps them quiet. */
export function nextHint(context: HintContext, now: number): Hint | null {
  const { guide } = context;
  if (!guide.hints || guide.tour?.status === "active") return null;
  // A clock set back never silences hints for longer than one interval.
  if (now >= guide.lastHintAt && now - guide.lastHintAt < HINT_INTERVAL_MS) return null;
  const rule = rules.find((entry) => !guide.seen.includes(entry.id) && entry.when(context));
  return rule ? { id: rule.id, title: rule.title, text: rule.text(context), action: rule.action } : null;
}
