import type { SettingsTab } from "./settings-catalog.ts";

/**
 * The entries of `settings-map.ts` Ask Moguri explains and links to but does not change (D94), each with its reason. A new entry
 * belongs here only when it is not a saved setting; `tests/ask-moguri-registry.test.ts` fails while it is on neither list.
 */
export const LINK_ONLY_REASONS = {
  title: "A group title. Its settings have their own addresses.",
  facts: "Shows facts to read. There is nothing to change.",
  filter: "Only filters or selects what this page shows. Nothing is saved.",
  input: "Part of a one-off action: it does nothing until you run that action in Settings.",
  action: "Runs a one-off action, which you start and confirm in Settings.",
  review: "Needs a review in Settings of exactly what will change before it is saved.",
  covered: "A part of another setting that Ask Moguri can change.",
} as const;
export type LinkOnlyReason = keyof typeof LINK_ONLY_REASONS;
export const LINK_ONLY: Partial<Record<SettingsTab, Partial<Record<LinkOnlyReason, readonly string[]>>>> = {
  general: { title: ["You", "Tour and hints", "Profiles", "Application", "OpenTelemetry export"], facts: ["GitHub updates"], action: ["Command line", "Settings file", "Active profile"], filter: ["Inspected profile directory"] },
  repositories: { title: ["Clone from URLs", "Workspace folders", "After adding"], facts: ["Import history", "Registered projects"], filter: ["Original import batch"],
    input: ["Repository URLs", "Import parent folder", "Workspace folder path", "Import once"], action: ["Missing project folders"] },
  project: { title: ["User guidance overrides", "Repository", "New-session defaults", "Folder access", "Sandbox", "Remote SSH workspace", "Scripts", "Run and cleanup", "Preview port and Porto", "Repository instructions and MCP",
    "Project Kanban", "Optional Linear team", "Tour prompt for this repository", "Isolated worktrees"], facts: ["Agent configuration found", "Affected linked worktrees"], filter: ["Configuration project"],
    input: ["Branch for missing defaults", "Managed worktree branch", "Managed worktree base", "Workspace reviewed for removal"], review: ["Remote name", "New remote URL", "Change remote URL"] },
  providers: { title: ["Agent harnesses", "Agent accounts", "Local models", "Chat names", "Review agent", "Claude Code sessions outside Moguri"], review: ["Watch Claude Code sessions started outside Moguri"], action: ["Accounts"], filter: ["Search model availability"], input: ["AWS Region", "Azure resource endpoint", "Azure deployments"] },
  localModels: { title: ["Endpoint credentials"], filter: ["Local model credential endpoint"] },
  kupo: { title: ["Automatic context compaction", "Complete policy", "Decision model", "Model and provider", "Preferences", "Workflows"], facts: ["Model capabilities", "Saved-policy availability"], covered: ["First AI lab", "Second AI lab"],
    review: ["Model profile JSON", "Lineage draft model", "Lineage critic model", "Reviewed draft lineage", "Reviewed critic lineage", "Lineage source kind", "Lineage source URL", "Lineage source text", "Lineage review expiry",
      "Lineage review limitations", "Reviewed exact lineage source", "Independent model pair"] },
  decisions: { facts: ["Saved-policy readiness"],
    covered: ["Use decision advice", "Who answers", "Model that decides", "Jev version", "Laya address", "Laya checkpoint", "Laya revision", "Laya needs a key", "Allow questions to leave this computer"] },
  github: { title: ["After each request", "Git pushes", "Branch names", "Pull request automation", "PR tour"], facts: ["Repository exceptions", "Repository prompts"] },
  mcpServers: { title: ["Servers", "Remote MCP access"], filter: ["Server"], action: ["Exact MCP JSON arguments", "OAuth connection"],
    input: ["MCP server name", "MCP server type", "MCP server command", "MCP server arguments", "MCP server URL", "MCP server sign-in", "Add a server", "Client ID", "Issuer URL", "Registered loopback redirect URI"],
    review: ["Allow Remote MCP access forwarding", "Confirm exact Remote MCP review"] },
  phone: { input: ["Tailscale login to allow"], action: ["Expose it on your tailnet", "Paired phones"] },
  hosts: { title: ["Work on another computer", "Let another computer work on this one"], review: ["Let paired computers use Moguri here", "Host access port"],
    input: ["Address of the other computer", "Pairing code from the other computer", "Name for the other computer", "Name of this computer there", "Computer name"] },
  marketplace: { input: ["Hook definition JSON", "Catalog source repository", "Catalog commit SHA", "Catalog path", "Marketplace package name", "Marketplace package version"], review: ["Installed capabilities"] },
  permissions: { title: ["Allowed execution environments"], action: ["Remembered approvals"], input: ["Allowed website", "Website allowance scope"] },
  sendbox: { title: ["Ready-to-use Sandbox"], input: ["Native source paths", "Native publication repository"], filter: ["Retained native execution", "Retained native publication"], review: ["SendBox version to review", "Publish to your files"] },
  remote: { title: ["Remote endpoint credentials"], facts: ["Remote runs"], filter: ["Remote model credential endpoint", "Inspected remote run"] },
  subagents: { input: ["Read-only assignment"] },
  scripts: { title: ["Script reviews", "Optional evolution"] },
  hooks: { input: ["Hook definition JSON", "Catalog source repository", "Catalog commit SHA", "Catalog path", "Marketplace package name", "Marketplace package version"], review: ["Installed capabilities"] },
  cache: { filter: ["Package manager"], facts: ["Dependency plan"], covered: ["Name", "Registry URL (HTTPS)", "Packages or @scope/*, one per line", "Advisory service URL"] },
  startup: { title: ["Shared global model", "Current-profile overrides"] },
  retention: { title: ["Encrypted storage", "Keep awake", "Automatic retention", "Automatic cleanup", "Structured answers", "Session disk"], filter: ["Stored session filter", "Stored session"], action: ["Manage stored sessions"],
    review: ["Session storage location", "Change storage location"] },
  budgets: { title: ["Local wind-down policy", "Model-specific USD overrides"], facts: ["Model prices"] },
  artifacts: { title: ["Documents"], filter: ["Artifacts project", "Search artifacts", "Retained artifact", "Artifact scope", "Retained role index", "Show archived documents", "Retained decision"], facts: ["Decision-provider history"],
    input: ["Artifact kind", "Artifact name", "Artifact folder", "Artifact work item", "Artifact text", "Artifact repository project", "Artifact source message", "Promoted artifact kind", "Promoted artifact name",
      "Artifact destination root", "Artifact commit branch", "Also commit to a new local branch"] },
  candidates: { title: ["Repository candidates", "Cascade / Critique", "Review staging and tests", "Budget wind-down checkpoints"], facts: ["Interrupted Remote host and Sandbox operations"],
    filter: ["Retained candidate", "Retained candidate transport", "Retained compound workflow", "Retained budget checkpoint", "Retained generation report", "Retained role proposal"],
    input: ["Candidate summary", "Candidate file path", "Proposed candidate file", "Proposed file text", "Candidate workspace name", "Original candidate transport ID", "Compound task", "Compound request plan",
      "Compound request architecture", "Compound source paths", "Compound new paths", "Compound validation script", "Compound test deadline", "Remote checkpoint source paths", "Checkpoint commit message", "Candidate generation task"],
    review: ["Reviewed compound input and model cost", "Reviewed compound staging and test", "Reviewed original checkpoint effects", "Reviewed exact peer source", "Reviewed accepted-work checkpoint Git branch",
      "Approve one generation call and proposal retention"] },
  instructions: { title: ["Structured instruction templates", "Instructions from Git"] },
  skills: { title: ["Find skills", "Publisher keys", "Blocked keys and versions"], input: ["Skill source type", "Skill source name", "Skill source location"], filter: ["Search skill source", "Saved skill publisher key"],
    action: ["Global skill folders"], review: ["Skill permitted paths", "Skill file access", "Skill artifact signature", "Pinned skill publisher", "Skill publisher public key", "Verify the publisher with an Ed25519 key I trust",
      "Block reason", "Saved publisher name", "Saved publisher public key", "Skill version digest to block"] },
  knowledge: { input: ["Knowledge tier", "Knowledge title", "Knowledge text", "Sky lifetime", "Promotion tier", "Promoted title", "Reviewed compressed text"], action: ["Promote"] },
  memory: { filter: ["Search repository memory"], action: ["Coding-style knowledge"] },
  voice: { title: ["Model", "Microphone and activation"], input: ["Speech model path", "Local WAV path"], review: ["Use a model you already have"], action: ["Dictate into this session"] },
  notifications: { title: ["Sounds", "Custom sounds"], input: ["Notification sound path", "Sound reviewed for removal"], covered: ["Play a sound"] },
  about: { facts: ["Moguri"], action: ["Updates"] },
};
export const linkOnlyReason = (section: SettingsTab, name: string): LinkOnlyReason | null =>
  (Object.entries(LINK_ONLY[section] ?? {}) as [LinkOnlyReason, readonly string[]][]).find(([, names]) => names.includes(name))?.[0] ?? null;

/** Fields that hold a token, key or password. A value proposed for one is dropped unread; the card opens the field for the user to type in. */
export interface SecretSetting { section: SettingsTab; name: string; /** What `item` names, so Settings opens on that row. */ item?: string;
  /** The setting to open, for a field that is named by a row or shows only after a step there. */
  open?: (item: string | undefined) => string }
export const SECRET_SETTINGS: readonly SecretSetting[] = [
  { section: "localModels", name: "API key", item: "the local endpoint's id" },
  { section: "decisions", name: "TypeSafe key", open: () => "Saved-policy readiness" },
  { section: "decisions", name: "Laya key", open: () => "Saved-policy readiness" },
  { section: "remote", name: "Remote model API key", item: "the remote endpoint's id" },
  { section: "linear", name: "Linear personal API key" },
  { section: "mcpServers", name: "Bearer credential (not saved in settings)", item: "the MCP server's id" },
  { section: "mcpServers", name: "Client secret, only if required", item: "the MCP server's id" },
  { section: "cache", name: "Bearer token", open: () => "Registry" },
  { section: "providers", name: "Provider API key", open: () => "Accounts" },
  { section: "general", name: "OTLP credential header values", item: "the header's name", open: (item) => item ? `OTLP ${item} value` : "OTLP credential header names" },
];
