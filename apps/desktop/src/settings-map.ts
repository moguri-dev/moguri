import { GUIDANCE_GROUPS, PR_AUTOMATION_LABELS, WORKFLOW_GUIDANCE_FIELDS } from "@moguri-dev/sdk";
import { EXPERIMENTS, type Experiment } from "./experiments.ts";
import { hostPlatform } from "./host.ts";
import { shownSettingName } from "./host-platform.ts";
import type { SettingsTab } from "./settings-catalog.ts";

/**
 * The addressable settings of every Settings section (D94): the accessible name of each control and the title of each group, as
 * the section's source writes them. A setting's address is its section id plus `settingSlug(name)`. Names built at run time
 * (one row per model, skill or server) are not listed; their group title is. `tests/settings-addresses.test.ts` compares this
 * list with the Settings source, so a new control without an address here fails.
 */
export const SECTION_SETTINGS: Record<SettingsTab, readonly string[]> = {
  general: [
    "Your name", "You", "Tour and hints", "Experience with coding agents", "Show hints while I work", "Profiles", "Show Moguri in the menu bar", "Keep agents running when the last window closes",
    "Check for and download updates automatically", "Application", "Command line", "Settings file", "OTLP collector origin", "OTLP trace sampling ratio",
    "OTLP encoding", "OTLP credential header names", "OTLP credential header values", "OpenTelemetry export", "GitHub updates", "Active profile", "Profile name", "Profile accent",
    "Inspected profile directory", "Enable metadata-only OTLP export", "Also send diagnostic logs", "Add GenAI semantic conventions",
  ],
  repositories: [
    "Repository URLs", "Original import batch", "Import parent folder", "Clone from URLs", "Import history", "Registered projects",
    "Workspace folder path", "Keep in sync", "Import once", "Workspace folders", "After adding", "Automatically remove projects whose folder is gone",
    "Missing project folders",
  ],
  project: [
    "Configuration project", "Default project workspace", "Default pull request workflow", "Screenshots of UI changes",
    "Installer when session work is done", "Installer command", "GitHub read access", "Read-only folders", "Denied folders", "Remote workspace path",
    "Play button script", "Cleanup script", "Project instruction override", "Porto executable", "Main branch", "Branch name pattern", "Preview port",
    "Enable Porto inventory", "Porto project", "Instructions file", "MCP file", "Branch for missing defaults", "Plan file", "User guidance overrides",
    "Repository", "New-session defaults", "Folder access", "Sandbox", "Remote SSH workspace", "Scripts", "Run and cleanup", "Preview port and Porto",
    "Agent configuration found", "Repository instructions and MCP", "Continue work from", "Merged PR destination", "Linked-PR GitHub read access",
    "Linear team UUID", "Show Kanban in this project's sessions", "Sync from GitHub (read-only)", "Import open issues and keep linked cards updated",
    "Enable read-only Linear import for this project", "Project Kanban", "Eligible Kanban phases", "Ticket workflow", "Optional Linear team",
    "Override the tour prompt for this repository", "Repository tour prompt", "Tour prompt for this repository", "Repository script trust",
    "Remote name", "New remote URL", "Change remote URL", "Affected linked worktrees", "Managed worktree branch", "Managed worktree base",
    "Workspace reviewed for removal", "Isolated worktrees",
    "Project startup control overrides", "Project SendBox configuration (null inherits global)", "Project scripts", "Reviewed project MCP servers",
  ],
  providers: [
    "Claude Agent transport", "Update Claude Code automatically", "Chat naming model", "Summarize new chat topics automatically", "Rename the chat when the topic changes", "Accounts",
    "Agent harnesses", "Agent accounts", "Local models", "Chat names", "Review agent", "Review model", "Claude Code sessions outside Moguri", "Watch Claude Code sessions started outside Moguri", "AWS Region", "Azure resource endpoint", "Azure deployments", "Search model availability",
    "Availability", "Enabled models and sources",
  ],
  localModels: ["Local model credential endpoint", "API key", "Endpoint credentials", "Local model endpoints"],
  kupo: [
    "Enable automatic Kupo", "Allow hosted or network routing data", "Enable automatic Kupo compaction", "Enable kupo Single", "Model and provider", "kupo classifier",
    "Classifier confidence threshold", "Automatic context compaction", "Model capabilities", "Complete policy", "Approved solvers",
    "Saved-policy availability", "Enable Cascade", "Enable Critique", "First AI lab", "Second AI lab", "Enable Council", "Council size",
    "Decision model", "Kupo decision model", "Use every enabled model", "Preferences", "Workflows", "Models", "Model profile JSON", "Lineage draft model", "Lineage critic model",
    "Reviewed draft lineage", "Reviewed critic lineage", "Lineage source kind", "Lineage source URL", "Lineage source text", "Lineage review expiry",
    "Lineage review limitations", "Reviewed exact lineage source", "Independent model pair", "kupo workflow", "Advanced automatic routing policy", "Complete compound routing policy",
  ],
  decisions: ["Use decision advice", "Who answers", "Model that decides", "Jev version", "TypeSafe key", "Laya address", "Laya checkpoint", "Laya revision", "Laya needs a key", "Laya key", "Allow questions to leave this computer",
    "Saved-policy readiness", "Decision provider policy"],
  github: [
    "Branch name prefix", "Wrap up when a request finishes", "Follow up on new reviews and failed CI", "Suggest skill improvements",
    "Detach pull requests when they merge", "After each request", "Git pushes", "Branch names", "Pull request automation", "Repository exceptions",
    "PR tour prompt", "PR tour", "Repository prompts",
  ],
  linear: ["Linear personal API key"],
  mcpServers: [
    "Server", "Exact MCP JSON arguments", "Bearer credential (not saved in settings)", "Servers", "Tool preference order", "MCP server name",
    "MCP server type", "MCP server command", "MCP server arguments", "MCP server URL", "MCP server sign-in", "Add a server",
    "Allow Remote MCP access forwarding", "Confirm exact Remote MCP review", "Remote MCP access", "Client ID", "Issuer URL",
    "Registered loopback redirect URI", "Client secret, only if required", "OAuth connection", "Configured MCP servers",
  ],
  sql: ["SQL daemon endpoint", "Use this daemon"],
  stainless: ["Stainless app location", "Use Stainless"],
  phone: [
    "Let paired phones reach Moguri", "Let paired phones use session terminals", "Notify paired phones", "Tailscale login to allow",
    "Phone gateway port", "Allowed Tailscale logins", "Expose it on your tailnet", "Paired phones",
  ],
  hosts: ["Let paired computers use Moguri here", "Host access port", "Address of the other computer", "Pairing code from the other computer", "Name for the other computer", "Name of this computer there",
    "Work on another computer", "Let another computer work on this one", "Computer name"],
  plugins: [],
  marketplace: [
    "Hook definition JSON", "Catalog source repository", "Catalog commit SHA", "Catalog path", "Marketplace package name", "Marketplace package version",
    "Installed capabilities",
  ],
  permissions: [
    "Default tool permission", "Default autonomy", "Global allowed environments", "Remembered approvals", "Allowed execution environments",
    "Allowed website", "Website allowance scope", "Local website allowlist", "Tool and exact-command permissions",
  ],
  sendbox: [
    "SendBox version to review", "Check public SendBox releases at startup and every four hours", "Prepare private session workspaces automatically",
    "Allow the selected model provider's HTTPS endpoint and DNS aliases", "Ready-to-use Sandbox", "Native source paths", "Retained native execution",
    "Native publication repository", "Retained native publication", "Publish to your files", "SendBox configuration",
  ],
  remote: ["Remote model credential endpoint", "Remote model API key", "Inspected remote run", "Remote endpoint credentials", "Remote runs", "SSH target (null disables)"],
  subagents: ["Maximum parallel children", "Enable read-only subagents", "Read-only assignment"],
  scripts: [
    "Script reviews", "Let the agent approve scripts with download or decode findings", "Optional evolution",
    "Let models propose skills, scripts and style knowledge for your review",
  ],
  hooks: [
    "Hook definition JSON", "Catalog source repository", "Catalog commit SHA", "Catalog path", "Marketplace package name", "Marketplace package version",
    "Installed capabilities",
  ],
  cache: [
    "Package manager", "Registry", "Name", "Registry URL (HTTPS)", "Packages or @scope/*, one per line", "Advisory service URL", "Bearer token",
    "Dependency plan",
  ],
  startup: [
    "Global default model", "Global default Kupo mode", "Global default thinking effort", "Default model", "Default Kupo mode",
    "Default thinking effort", "Default response verbosity", "Shared global model", "Current-profile overrides", "Global and current-profile startup defaults",
  ],
  interactions: [
    "Scheduling in an idle chat", "Interrupted chats after a restart", "Continue a chat when its usage limit resets", "Ask before attaching content from a session",
    "Ask before closing the terminal pane", "Confirm before detaching a child session", "Ask before importing a repository a chat wrote code in",
    "Allow Sandbox model retries from the saved workspace snapshot", "Send the next queued prompt when a turn finishes",
  ],
  worktrees: ["Remove unused worktrees after this many days", "Worktrees folder", "Give each session a temporary folder", "Where sessions work"],
  video: ["Frames sampled per second of video", "Most frames sampled from one video", "Transcribe the video's audio"],
  retention: [
    "Keep-awake tail minutes", "When archiving a session with subsessions", "When deleting a session with subsessions",
    "Prevent idle sleep while this profile has work running", "Confirm before archiving a session", "Confirm before deleting a session",
    "Confirm before archiving multiple sessions", "Confirm before deleting multiple sessions", "Remove pushed worktrees and branches when archiving",
    "Keep my answers to questions as artifacts", "Encrypted storage", "Keep awake", "Automatic retention", "Automatic cleanup", "Structured answers",
    "Session storage location", "Change storage location", "Limit session worktrees to a virtual disk", "Virtual disk size", "Session disk",
    "Stored session filter", "Stored session", "Manage stored sessions",
    "Archive completed sessions", "Completed archive days", "Archive sessions whose pull request merged", "Merged archive days", "Delete archived sessions",
    "Archived retention days",
  ],
  compaction: ["Compact long chats automatically", "Start compacting at", "Token ceiling", "Keep recent turns", "Summary length"],
  budgets: [
    "Estimate costs from each model's provider API prices", "Use API-price estimates for USD limits (not exact billing caps)", "Local wind-down policy",
    "Model-specific USD overrides", "Current-profile hard policy", "Global hard policy", "Model prices", "Budget wind-down policy", "Budget model estimates",
  ],
  artifacts: ["Artifacts project", "Search artifacts", 
    "Retained artifact", "Artifact kind", "Artifact scope", "Retained role index", "Artifact name", "Artifact folder", "Artifact work item",
    "Artifact text", "Artifact repository project", "Artifact source message", "Promoted artifact kind", "Promoted artifact name",
    "Show archived documents", "Documents", "Retained decision", "Decision-provider history", "Artifact destination root", "Artifact commit branch",
    "Also commit to a new local branch",
  ],
  candidates: [
    "Retained candidate", "Candidate summary", "Candidate file path", "Proposed candidate file", "Proposed file text", "Repository candidates",
    "Candidate workspace name", "Retained candidate transport", "Original candidate transport ID", "Interrupted Remote host and Sandbox operations",
    "Compound task", "Compound request plan", "Compound request architecture", "Compound source paths", "Compound new paths",
    "Compound validation script", "Compound test deadline", "Reviewed compound input and model cost", "Retained compound workflow",
    "Reviewed compound staging and test", "Cascade / Critique", "Review staging and tests", "Retained budget checkpoint",
    "Reviewed original checkpoint effects", "Remote checkpoint source paths", "Reviewed exact peer source", "Checkpoint commit message",
    "Reviewed accepted-work checkpoint Git branch", "Budget wind-down checkpoints", "Candidate generation task",
    "Approve one generation call and proposal retention", "Retained generation report", "Retained role proposal",
  ],
  instructions: ["Global user guidance", "Structured instruction templates", "Instructions from Git"],
  systemPrompt: ["Editable system prompt"],
  skills: [
    "All skills", "Skill source type", "Skill source name", "Skill source location", "Search skill source", "Find skills", "Skill gateway",
    "Global skill folders", "Skill permitted paths", "Skill file access", "Saved skill publisher key", "Skill artifact signature",
    "Pinned skill publisher", "Skill publisher public key", "Verify the publisher with an Ed25519 key I trust", "Block reason", "Saved publisher name",
    "Saved publisher public key", "Skill version digest to block", "Publisher keys", "Blocked keys and versions",
  ],
  knowledge: ["Knowledge tier", "Knowledge title", "Knowledge text", "Sky lifetime", "Promotion tier", "Promoted title", "Reviewed compressed text", "Promote"],
  memory: [
    "Enable repository indexing and search", "Add relevant source snippets to model context",
    "Add reviewed Sky/Terra/Glacier knowledge to model context", "Search repository memory", "Coding-style knowledge",
  ],
  appearance: ["Theme", "Clock", "Color palette", "Customize color mode"],
  accessibility: ["Commands shortcut", "Terminal copy shortcut", "Open Moguri shortcut", "Voice shortcut"],
  voice: [
    "Enable voice dictation", "Prepare microphone while composer is focused", "Voice input device", "Hold dictation shortcut to talk",
    "Dictation language", "Native speech backend", "Speech model path", "Local WAV path", "Model", "Use a model you already have",
    "Microphone and activation", "Dictate into this session",
  ],
  notifications: [
    "Sound reviewed for removal", "Notification sound path", "Show in-app attention dots and icons", "Show OS banners when Moguri is in the background",
    "Include session title and message preview in OS banners and phone notifications", "Play a sound", "Play application sounds while Moguri is focused",
    "Sounds", "Custom sounds",
  ],
  about: ["Moguri", "Updates"],
  experimental: (EXPERIMENTS as readonly Experiment[]).map((experiment) => experiment.title),
};

/** The agent harness cards of Settings / Model providers. */
export const AGENT_HARNESSES = [
  { key: "claudeAgent", name: "Claude Agent", executable: "Claude Code executable" }, { key: "codexAgent", name: "Codex Agent", executable: "Codex executable" },
  { key: "antigravityAgent", name: "Antigravity Agent", executable: "Antigravity CLI executable" }, { key: "geminiAgent", name: "Gemini CLI Agent", executable: "Gemini CLI executable" },
] as const;
const guidanceLabels = GUIDANCE_GROUPS.flatMap((group) => group.fields.map((field) => field.label));
/**
 * Settings whose names the source builds from a fixed list at run time, so the source scan can't read them. They come from the same
 * lists here. Rows named by the user's own data (a server, a folder, a model) stay under their group title.
 */
export const GENERATED_SETTINGS: Partial<Record<SettingsTab, readonly string[]>> = {
  project: [...Object.values(PR_AUTOMATION_LABELS), "Push method for this project", ...WORKFLOW_GUIDANCE_FIELDS.flatMap(({ label }) => [`Override ${label}`, `Project ${label}`]),
    ...["backlog", "inProgress", "review", "done"].map((state) => `GitHub ${state} column`)],
  providers: AGENT_HARNESSES.flatMap(({ name, executable }) => [`Enable ${name}`, executable]),
  github: [...Object.values(PR_AUTOMATION_LABELS), "Push method"],
  instructions: [...guidanceLabels, "Instructions repository", "Instructions branch or tag", "Instructions file"],
  notifications: ["Play a sound: needs attention", "Needs attention sound", "Play a sound: session completed", "Session completed sound"],
};
/** Every setting of a section that has an address. */
export const sectionSettings = (section: SettingsTab): readonly string[] => [...SECTION_SETTINGS[section], ...GENERATED_SETTINGS[section] ?? []];

/** Lowercase words joined by hyphens, from a setting's accessible name: "Color palette" is `color-palette`. */
export const settingSlug = (name: string): string => name.normalize("NFKD").toLowerCase().replace(/['\u2019]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

/** Settings search: every query word appears in one setting name of the section. */
export function settingNameMatches(section: SettingsTab, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return words.length > 0 && sectionSettings(section).some((name) => { const text = shownSettingName(name, hostPlatform).toLowerCase(); return words.every((word) => text.includes(word)); });
}
