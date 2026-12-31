import { Type } from "typebox";
import {
  AutomaticKupoSettingsSchema, BRANCH_PREFIX_PATTERN, BUDGET_WARNING, BoardConfigSchema, BudgetLimitSchema, CompoundSettingsSchema, DEFAULT_PR_AUTOMATION, DEFAULT_PR_TOUR_PROMPT,
  DEFAULT_SESSION_LIFECYCLE, DEFAULT_STALE_WORKTREE_DAYS, DEFAULT_VIDEO_FPS, DEFAULT_VIDEO_MAX_FRAMES, DependencyRegistryConfigSchema, GUIDANCE_GROUPS, InstructionsSourceSchema, OtlpInputSchema, PR_AUTOMATION_LABELS,
  PhoneGatewaySettingsSchema, ProjectSettingsSchema, RemoteTargetSchema, SYSTEM_PROMPT_WARNING, SettingsSchema, ToolPreferencesSchema, VIRTUAL_DISK_SIZES_GIB, WORKFLOW_GUIDANCE_FIELDS,
  WebScopeSchema, appearanceErrors, autonomyLabel, autonomyValues, canonicalOtlpInput, canonicalWebSite, defaultClaudeAgentSettings, defaultCodexAgentSettings, defaultAcpAgentSettings,
  defaultCompactionSettings, defaultKupoCompaction, defaultKupoSettings, defaultKupoWorkflows, defaultSandboxManagement, defaultStainlessSettings, effectiveToolPreferences,
  effectivePrTourPrompt, isAgentHarnessModel, isHostPath, kupoModes, parseShortcut, sqlEndpoint, themePalettes, toolMethods, validateShortcutSet,
  type AutomaticKupoSettings, type BudgetLimit, type ControlDefaults, type DependencyRegistryConfig, type OtlpInput, type ProjectSettings, type ThinkingEffort, type UserSettings,
} from "@moguri-dev/sdk";
import {
  SettingProblem, choice, list, number, same, structured, text, toggle, type AskSetting, type Choice, type Lens, type SettingOptions, type SettingScope, type SettingState,
} from "./ask-moguri-setting.ts";
import {
  applicationScope, autoRemoveScope, boardScope, decisionScope, diskScope, folderSyncScope, globalBudgetScope, guideScope, isFolderChat, liveSnapshot, modelOf, modelScope, phaseHasIssues, phoneScope,
  policyScope, profileBudgetScope, profileScope, projectScope, providerScope, registryScope, settingsScope, skillScope, telemetryScope, trustScope, websiteScope,
  type AllowedSite, type Board, type BudgetDocument, type TrustDocument,
} from "./ask-moguri-scopes.ts";
import { EXPERIMENTS, readExperiments, writeExperiment, type Experiment } from "./experiments.ts";
import { GUIDE_LEVELS, type GuideState } from "./guide.ts";
import { localPath } from "./local-path.ts";
import type { SettingsTab } from "./settings-catalog.ts";
import { AGENT_HARNESSES } from "./settings-map.ts";

/** A setting's value inside its saved document. `fallback` is what an absent field means; `base` completes an absent group. */
const at = <D>() => <K extends keyof D, P extends keyof NonNullable<D[K]>>(key: K, property: P, fallback?: NonNullable<D[K]>[P] | null, base: Partial<NonNullable<D[K]>> = {}): Lens<D> => ({
  read: ({ document }) => (document[key] as NonNullable<D[K]> | undefined)?.[property] ?? fallback ?? null,
  write: ({ document }, value: NonNullable<D[K]>[P]) => ({ ...document, [key]: { ...base, ...document[key], [property]: value } }),
});
/** A value held directly in the document. */
const direct = <D>() => <K extends keyof D>(key: K, fallback?: D[K]): Lens<D> => ({
  read: ({ document }) => document[key] ?? fallback ?? null, write: ({ document }, value: D[K]) => ({ ...document, [key]: value }),
});
/** Saves `from` as absent, for a choice that means "use the default". */
const absentAs = <D>(lens: Lens<D>, from: unknown): Lens<D> => ({
  read: (state) => lens.read(state) ?? from, write: (state, value: unknown) => lens.write(state, (same(value, from) ? undefined : value) as never),
});
/** Drops an optional group once nothing is left in it, as Settings does. */
const withoutEmpty = <D>(lens: Lens<D>, key: keyof D): Lens<D> => ({ ...lens, write: (state, value) => {
  const next = lens.write(state, value), group = next[key] as object | undefined;
  return group && Object.values(group).every((entry) => entry === undefined) ? { ...next, [key]: undefined } : next;
} });
const profile = at<UserSettings>(), wholeProfile = direct<UserSettings>(), application = direct<Awaited<ReturnType<typeof applicationScope.read>>["document"]>();
const project = at<ProjectSettings>(), wholeProject = direct<ProjectSettings>(), board = at<Board>(), wholeBoard = direct<Board>();
const choices = (...entries: readonly (readonly [value: string, label: string])[]): Choice[] => entries.map(([value, label]) => ({ value, label }));
const S = settingsScope, P = projectScope;
const PROJECT = { project: true } as const;

/** Warnings for changes in one direction only: turning a switch on or off, or choosing particular values. */
const to = (wanted: unknown, warning: string) => (_before: unknown, after: unknown) => same(after, wanted) ? warning : null;
/** For a list: warns when an entry is added or changed, or when one is taken away. */
const entries = (value: unknown): unknown[] => Array.isArray(value) ? value : value && typeof value === "object" ? Object.values(value).flatMap(entries) : [];
const missingFrom = (from: unknown, other: unknown) => entries(from).some((entry) => !entries(other).some((candidate) => same(entry, candidate)));
const gains = (warning: string) => (before: unknown, after: unknown) => missingFrom(after, before) ? warning : null;
const loses = (warning: string) => (before: unknown, after: unknown) => missingFrom(before, after) ? warning : null;
const on = (warning: string) => to(true, warning), off = (warning: string) => to(false, warning);
/** For a value that names a program, place or host: clearing it needs no warning. */
const named = (warning: string) => (_before: unknown, after: unknown) => after === "" || after === "none" || after === null ? null : warning;
const problem = (condition: unknown, reason: string): void => { if (condition) throw new SettingProblem(reason); };
/** Runs a check Settings itself uses and passes its message on. */
function reasoned<T>(run: () => T): T { try { return run(); } catch (error) { throw new SettingProblem(error instanceof Error ? error.message : "Settings does not accept that value."); } }
const absolute = (value: string): string => { const path = localPath(value); problem(!isHostPath(path), "Use an absolute path, or one starting with ~/."); return path; };
const words = { absolute: "an absolute path, or one starting with `~/`" };

// Kupo: each workflow has its own fields, so a setting of another workflow explains itself instead of being changed.
const engine = (workflow: UserSettings["kupo"]["workflow"], name: string) => (settings: UserSettings) =>
  problem(settings.kupo.workflow !== workflow, `This applies only while the Kupo engine is ${name}. Change the Kupo engine first.`);
const automaticKupo = (settings: UserSettings): AutomaticKupoSettings => { engine("auto", "Automatic")(settings); return settings.kupo as AutomaticKupoSettings; };
const kupo = <T>(read: (policy: AutomaticKupoSettings) => T, write: (policy: AutomaticKupoSettings, value: T) => Partial<AutomaticKupoSettings>): Lens<UserSettings> => ({
  read: ({ document }) => read(automaticKupo(document)),
  write: ({ document }, value: T) => { const policy = automaticKupo(document); return { ...document, kupo: { ...policy, ...write(policy, value) } }; },
});
const workflows = (policy: AutomaticKupoSettings) => policy.workflows ?? defaultKupoWorkflows();
const kupoWorkflow = (key: "cascade" | "critique" | "council") => kupo((policy) => workflows(policy)[key].enabled, (policy, enabled) => ({ workflows: { ...workflows(policy), [key]: { ...workflows(policy)[key], enabled } } }));
const routable = (state: SettingState<UserSettings>) => liveSnapshot(state.context).provider.models.filter((model) => !model.synthetic && !isAgentHarnessModel(model));
const modelChoices = (state: SettingState<UserSettings>): Choice[] => liveSnapshot(state.context).provider.models.map((model) => ({ value: model.id, label: model.name }));
const singleKupo: Lens<UserSettings> = {
  read: ({ document }) => { engine("single", "Legacy: classifier")(document); return document.kupo.classifierModelId ?? "none"; },
  write: ({ document }, value: string) => ({ ...document, kupo: { ...document.kupo, classifierModelId: value === "none" ? null : value } }),
};
const kupoPolicy = (workflow: "auto" | "compound"): Lens<UserSettings> => ({
  read: ({ document }) => { engine(workflow, workflow === "auto" ? "Automatic" : "Legacy: reviewed Cascade / Critique")(document); return document.kupo; },
  write: ({ document }, value: UserSettings["kupo"]) => ({ ...document, kupo: value }),
});
const approvedModels = (value: string[], state: SettingState<UserSettings>): string[] => {
  const known = new Set([...routable(state).map((model) => model.id), ...state.document.kupo.approvedModelIds]), unknown = value.find((id) => !known.has(id));
  problem(unknown, `"${unknown}" is not a model Kupo can use in this profile.`);
  return value;
};

// New-session defaults: the same field changes the Settings page makes for each choice.
type Startup = "global" | "profile";
function defaults(scope: Startup, patch: ControlDefaults, remove: (keyof ControlDefaults)[] = []) {
  return (settings: UserSettings): UserSettings => {
    const next: ControlDefaults = { ...settings.startup[scope], ...patch };
    for (const key of remove) delete next[key];
    return { ...settings, startup: { ...settings.startup, [scope]: next } };
  };
}
const startup = <T extends string>(scope: Startup, read: (values: ControlDefaults, settings: UserSettings, state: SettingState<UserSettings>) => string, write: (value: T, settings: UserSettings) => ReturnType<typeof defaults>): Lens<UserSettings> =>
  ({ read: (state) => read(state.document.startup[scope], state.document, state), write: ({ document }, value: T) => write(value, document)(document) });
const defaultModel = (state: SettingState<UserSettings>, scope: Startup) => {
  const { global, profile: own } = state.document.startup, snapshot = liveSnapshot(state.context);
  const id = scope === "profile" && Object.hasOwn(own, "modelId") ? own.modelId : Object.hasOwn(global, "modelId") ? global.modelId : scope === "profile" ? snapshot.lastModelSelection?.modelId : undefined;
  return snapshot.provider.models.find((model) => model.id === id);
};
const effortChoices = (scope: Startup) => ({ from: "`default`, or a thinking effort of the chosen default model", list: (state: SettingState<UserSettings>): Choice[] => {
  const model = defaultModel(state, scope);
  problem(!model || model.synthetic, "Choose a default model with its own thinking efforts first.");
  return [{ value: "default", label: "Provider default" }, ...(model!.thinkingLevels ?? []).map((effort) => ({ value: effort, label: effort }))];
} });
const modeChoices = (scope: Startup) => ({ from: `${scope === "profile" ? "`inherit`, " : ""}${kupoModes.map((mode) => `\`${mode.id}\``).join(", ")}`, list: (state: SettingState<UserSettings>): Choice[] => {
  problem(!defaultModel(state, scope)?.synthetic, "This applies only while the default model is Kupo.");
  return [...(scope === "profile" ? [{ value: "inherit", label: "Use shared global / last selected mode" }] : []), ...kupoModes.map((mode) => ({ value: mode.id, label: mode.name }))];
} });
const effort = (scope: Startup) => startup<string>(scope, (values) => values.modelOptions?.thinkingEffort ?? "default", (value) =>
  value === "default" ? defaults(scope, {}, ["modelOptions"]) : defaults(scope, { modelOptions: { thinkingEffort: value as ThinkingEffort } }));

const shortcut = (section: SettingsTab, name: string, lens: Lens<UserSettings>) => text(section, name, S, { max: 80, accepts: "a shortcut such as `Primary+Shift+KeyO`, or `none`",
  check: (value, state) => {
    reasoned(() => parseShortcut(value));
    const next = lens.write(state, value as never), errors = validateShortcutSet({ voice: next.voice.shortcut ?? VOICE_SHORTCUT, ...SHORTCUTS, ...next.shortcuts });
    problem(errors.length, errors.join(" "));
    return value;
  } }, lens);
const SHORTCUTS = { commands: "Primary+KeyK", terminalCopy: "Primary+Shift+KeyC", openApp: "Primary+Shift+KeyO" }, VOICE_SHORTCUT = "Control+Space";

const sound = (key: "needsInputSound" | "completedSound", property: "enabled" | "id"): Lens<UserSettings> => ({
  read: ({ document }) => (document.notifications[key] ?? { enabled: true, id: "default" })[property],
  write: ({ document }, value: never) => ({ ...document, notifications: { ...document.notifications, [key]: { ...(document.notifications[key] ?? { enabled: true, id: "default" }), [property]: value } } }),
});
const soundChoices = { from: "`default`, or the name of an imported sound", list: (state: SettingState<UserSettings>): Choice[] =>
  [{ value: "default", label: "Moguri default" }, ...liveSnapshot(state.context).notificationSounds.map((entry) => ({ value: entry.id, label: entry.name }))] };

const guidance = (key: string): Lens<UserSettings> => ({
  read: ({ document }) => (document.guidance as Record<string, string> | undefined)?.[key] ?? "",
  write: ({ document }, value: string) => ({ ...document, guidance: { ...document.guidance, [key]: value || undefined } }),
});
const instructionsSource = (key: "repository" | "ref" | "path"): Lens<Awaited<ReturnType<typeof applicationScope.read>>["document"]> => ({
  read: ({ document }) => document.instructionsSource?.[key] ?? "",
  write: ({ document }, value: string) => {
    if (key === "repository") return { ...document, instructionsSource: value ? { ...document.instructionsSource, repository: value } : undefined };
    problem(!document.instructionsSource, "Choose the instructions repository first.");
    return { ...document, instructionsSource: { ...document.instructionsSource!, [key]: value || undefined } };
  },
});
const sourcePattern = (key: "ref" | "path") => (InstructionsSourceSchema.properties[key] as { pattern?: string }).pattern;
const GUIDANCE_WARNING = "Agents follow this text in every chat it covers, also when they act without asking you. Read all of it, and check that it asks only for what you want.";
const INSTRUCTIONS_WARNING = "Moguri keeps following this repository. Whoever can write to it can change the instructions every chat on this computer starts with.";
const otlp = <K extends keyof OtlpInput>(key: K, build: (input: Required<OtlpInput>, value: Required<OtlpInput>[K]) => Required<OtlpInput> = (input, value) => ({ ...input, [key]: value })): Lens<Required<OtlpInput>> =>
  ({ read: ({ document }) => document[key], write: ({ document }, value: Required<OtlpInput>[K]) => reasoned(() => canonicalOtlpInput(build(document, value))) });
const OTLP_WARNING = "Moguri sends this profile's metadata, such as timings, model names and error categories, to the collector set here for as long as the export is on.";

const budget: Lens<BudgetDocument> = { read: ({ document }) => document.limit, write: (_state, value: BudgetLimit | null) => ({ limit: value }) };
const budgetRules = { schema: Type.Union([BudgetLimitSchema, Type.Null()]), accepts: "`{\"tokens\": 1000000}`, `{\"usd\": 20}`, both, or `null` for no limit",
  check: (value: BudgetLimit | null) => { problem(value && value.tokens === undefined && value.usd === undefined, "Set a token limit, a USD limit or both."); return value; } };
const budgetWarning = (where: string) => (_before: unknown, after: unknown) => after === null ? `This removes the hard limit ${where}. Nothing stops model calls from costing more.` :
  `This sets how much model use is allowed ${where}. ${BUDGET_WARNING}`;

const confirmation = (key: "confirmArchive" | "confirmDelete" | "confirmBulkArchive" | "confirmBulkDelete", name: string, what: string) =>
  toggle("retention", name, S, profile("retention", key, true), { protect: off(`Moguri stops asking before it ${what}.`) });
const retention = (label: string, days: string, enabled: "archiveCompleted" | "archiveMerged" | "deleteArchived", after: "archiveAfterDays" | "archiveMergedAfterDays" | "afterDays", warning?: string) => [
  toggle("retention", label, S, profile("retention", enabled, false), warning ? { protect: on(warning) } : {}),
  number("retention", days, S, { min: 1, max: 3650, integer: true, unit: "days" }, profile("retention", after, 7), warning ? { protect: warning } : {}),
];
const DELETES = "Archived sessions older than the set number of days are deleted permanently, by themselves, with every artifact they saved. That can't be undone.";

const harness = (entry: typeof AGENT_HARNESSES[number], property: "enabled" | "executablePath"): Lens<UserSettings> => {
  const base = () => entry.key === "claudeAgent" ? defaultClaudeAgentSettings() : entry.key === "codexAgent" ? defaultCodexAgentSettings() : defaultAcpAgentSettings();
  return { read: ({ document }) => (document[entry.key] ?? base())[property] ?? (property === "enabled" ? false : ""),
    write: ({ document }, value: string | boolean) => ({ ...document, [entry.key]: { ...base(), ...document[entry.key], [property]: value === "" ? null : value } }) };
};
const TITLES = { enabled: true, modelId: null };

const inherited = (lens: Lens<ProjectSettings>) => absentAs(lens, "inherit");
const PUSH = choices(["ssh", "Git over SSH"], ["https", "Git over HTTPS"], ["gh", "GitHub CLI (gh)"]);
const scriptChoices = { from: "`none`, or the name of a project script", list: ({ document }: SettingState<ProjectSettings>): Choice[] =>
  [{ value: "none", label: "None" }, ...document.scripts.map((script) => ({ value: script.id, label: script.name }))] };
const projectText = (key: "instructionsPath" | "mcpPath" | "planPath", name: string) => text("project", name, P, { max: 4096, accepts: "a path inside the repository" }, wholeProject(key), PROJECT);
const projectJson = <K extends keyof ProjectSettings>(key: K, name: string, accepts: string, options: SettingOptions<ProjectSettings>) =>
  structured("project", name, P, { schema: ProjectSettingsSchema.properties[key], accepts }, wholeProject(key), { ...PROJECT, ...options });
const folders = (key: "readOnlyFolders" | "deniedFolders", name: string, warning: string) => list("project", name, P, { schema: ProjectSettingsSchema.properties[key], accepts: "folders inside the repository, such as `docs`" }, wholeProject(key), { ...PROJECT, protect: loses(warning) });
const phases = { from: "the id or name of a board phase", list: ({ document }: SettingState<Board>): Choice[] => document.columns.map((column) => ({ value: column.id, label: column.name })) };
const githubPhase = (key: keyof Board["githubSync"]["phases"]): Lens<Board> => ({ read: ({ document }) => document.githubSync.phases[key],
  write: ({ document }, value: string) => ({ ...document, githubSync: { ...document.githubSync, phases: { ...document.githubSync.phases, [key]: value } } }) });

const ENVIRONMENTS = { all: ["Local", "Sandbox", "Remote"], protected: ["Sandbox", "Remote"], sandbox: ["Sandbox"], remote: ["Remote"] } as const;
type EnvironmentChoice = keyof typeof ENVIRONMENTS;
const AUTONOMY_WARNING: Record<string, string> = {
  inherit: "New chats follow the shared default, which may let tools and commands run without asking you.",
  Guided: "New chats make small changes by themselves and ask you before riskier ones.",
  Autopilot: "New chats edit files, run commands and use the network without asking you first.",
  "Autopilot Max": "New chats keep working by themselves, run commands, use the network and push without asking you first. That can also use a lot of model calls.",
};
const allowed = (value: AllowedSite[], state: SettingState<unknown>): AllowedSite[] => value.map((entry) => ({ ...entry, site: reasoned(() => canonicalWebSite(entry.site)) })).map((entry) => {
  const { scope } = entry, snapshot = liveSnapshot(state.context);
  problem(scope.kind === "project" && !snapshot.projects.some((item) => item.id === scope.projectId) || scope.kind === "session" && !snapshot.sessions.some((item) => item.id === scope.sessionId), "That project or chat does not exist in this profile.");
  return entry;
});
const permissionRules: Lens<UserSettings> = {
  read: ({ document }) => ({ tools: document.permissions.tools, commands: document.permissions.commands }),
  write: ({ document }, value: Pick<UserSettings["permissions"], "tools" | "commands">) => ({ ...document, permissions: { ...document.permissions, ...value } }),
};
const permissionSchema = Type.Object({ tools: SettingsSchema.properties.permissions.properties.tools, commands: SettingsSchema.properties.permissions.properties.commands }, { additionalProperties: false });

type Phone = Awaited<ReturnType<typeof phoneScope.read>>["document"];
const LIFECYCLE = { keepAwake: false, tailMinutes: 5 }, DISK_GIB = 50, SQL_ENDPOINT = "http://127.0.0.1:9147";
const compaction = <K extends keyof ReturnType<typeof defaultCompactionSettings>>(key: K) => profile("compaction", key, defaultCompactionSettings()[key], defaultCompactionSettings());
/** A choice whose saved value is a number, or null for "none". */
const numeric = (lens: Lens<UserSettings>): Lens<UserSettings> => ({ read: (state) => String(lens.read(state) ?? "none"), write: (state, value: string) => lens.write(state, (value === "none" ? null : Number(value)) as never) });
const workspace = <K extends keyof NonNullable<UserSettings["workspace"]>>(key: K, fallback: string | number | boolean) => withoutEmpty(absentAs(profile("workspace", key), fallback), "workspace");
const video = <K extends keyof NonNullable<UserSettings["video"]>>(key: K, fallback: number | boolean) => withoutEmpty(absentAs(profile("video", key), fallback), "video");
const shortcutKey = (key: keyof typeof SHORTCUTS): Lens<UserSettings> => ({ read: ({ document }) => document.shortcuts?.[key] ?? SHORTCUTS[key],
  write: ({ document }, value: string) => ({ ...document, shortcuts: { commands: SHORTCUTS.commands, terminalCopy: SHORTCUTS.terminalCopy, ...document.shortcuts, [key]: value } }) });
const stainless = (key: "enabled" | "appPath"): Lens<UserSettings> => ({ read: ({ document }) => (document.integrations?.stainless ?? defaultStainlessSettings())[key] ?? "",
  write: ({ document }, value: string | boolean) => ({ ...document, integrations: { sql: { enabled: false, endpoint: SQL_ENDPOINT }, ...document.integrations,
    stainless: { ...defaultStainlessSettings(), ...document.integrations?.stainless, [key]: value === "" ? null : value } } }) });
const experimentScope = (id: string): SettingScope<{ on: boolean }> => ({ live: true, read: ({ sdk }) => ({ document: { on: readExperiments(sdk.profileId).has(id) }, revision: 0 }),
  save: async ({ sdk }, next) => { writeExperiment(sdk.profileId, id, next.on); } });

/** Every setting Ask Moguri can put on a card. `tests/ask-moguri-registry.test.ts` fails when a setting is neither here nor in `ask-moguri-link-only.ts`. */
export const ASK_MOGURI_SETTINGS: readonly AskSetting[] = [
  // General
  text("general", "Your name", S, { max: 80, pattern: "^[^\\u0000-\\u001f\\u007f<>]*$", empty: "no name" }, { read: ({ document }) => document.user?.name ?? "", write: ({ document }, value: string) => ({ ...document, user: value ? { ...document.user, name: value } : {} }) }),
  choice("general", "Experience with coding agents", guideScope, choices(...GUIDE_LEVELS.map(({ id, label }) => [id, label] as const)), direct<Pick<GuideState, "level" | "hints">>()("level")),
  toggle("general", "Show hints while I work", guideScope, direct<Pick<GuideState, "level" | "hints">>()("hints")),
  toggle("general", "Show Moguri in the menu bar", applicationScope, application("menuBar")),
  toggle("general", "Keep agents running when the last window closes", applicationScope, application("keepServiceOnWindowClose", true)),
  toggle("general", "Check for and download updates automatically", applicationScope, application("automaticUpdates"), { protect: off("Moguri stops downloading updates, including security fixes. You have to check for them yourself.") }),
  toggle("general", "Enable metadata-only OTLP export", telemetryScope, otlp("enabled"), { protect: on(OTLP_WARNING) }),
  text("general", "OTLP collector origin", telemetryScope, { max: 2048, accepts: "an HTTPS URL, or http:// on 127.0.0.1 or [::1]", empty: "no collector, which also turns the export off" },
    { read: ({ document }) => document.endpoint ?? "", write: ({ document }, value: string) => reasoned(() => canonicalOtlpInput(value ? { ...document, endpoint: value } : { ...document, endpoint: null, enabled: false, headers: [] })) }, { protect: named(OTLP_WARNING) }),
  number("general", "OTLP trace sampling ratio", telemetryScope, { min: 0, max: 1, integer: false }, otlp("samplingRatio"), { protect: OTLP_WARNING }),
  choice("general", "OTLP encoding", telemetryScope, choices(["json", "JSON"], ["protobuf", "Protobuf"]), otlp("encoding"), { protect: OTLP_WARNING }),
  list("general", "OTLP credential header names", telemetryScope, { schema: OtlpInputSchema.properties.headers, accepts: "header names only, such as `x-api-key`. Their values are secrets",
    check: (value: string[]) => value.map((name) => name.toLowerCase()).sort() }, otlp("headers"), { protect: OTLP_WARNING }),
  toggle("general", "Also send diagnostic logs", telemetryScope, otlp("logs"), { protect: on(OTLP_WARNING) }),
  toggle("general", "Add GenAI semantic conventions", telemetryScope, otlp("genai"), { protect: on(OTLP_WARNING) }),
  text("general", "Profile name", profileScope, { max: 80, pattern: "^[^\\u0000-\\u001f\\u007f]+$" }, direct<{ name: string; color: string | null }>()("name")),
  text("general", "Profile accent", profileScope, { max: 7, accepts: "a color such as `#557799`", pattern: "^#[0-9a-fA-F]{6}$", empty: "no accent" },
    { read: ({ document }) => document.color ?? "", write: ({ document }, value: string) => ({ ...document, color: value || null }) }),

  // Repositories
  toggle("repositories", "Keep in sync", folderSyncScope, direct<{ on: boolean }>()("on"), { item: "the workspace folder's path" }),
  toggle("repositories", "Automatically remove projects whose folder is gone", autoRemoveScope, direct<{ on: boolean }>()("on"),
    { protect: on("When a project's folder disappears, Moguri removes the project and its chats by itself. Your documents are kept.") }),

  // One project
  choice("project", "Default project workspace", P, choices(["worktree", "A new worktree"], ["checkout", "The project checkout"]), {
    read: ({ document, context }) => { problem(isFolderChat(context), "A repository from a workspace folder always works in its own worktree."); return document.repo.workspaceMode ?? "worktree"; },
    write: project("repo", "workspaceMode").write }, { ...PROJECT, protect: to("checkout", "Agents work directly in your own checkout, where they can change your uncommitted work.") }),
  choice("project", "Default pull request workflow", P, choices(["draft", "Open a draft pull request"], ["none", "No pull request"]), project("repo", "pullRequests", "draft"), PROJECT),
  choice("project", "Screenshots of UI changes", P, choices(["ui-changes", "When the UI changes"], ["off", "Off"]), project("repo", "screenshots", "ui-changes"), PROJECT),
  choice("project", "Installer when session work is done", P, choices(["ask", "Ask"], ["build", "Build"], ["skip", "Skip"]), absentAs(project("repo", "installers"), "ask"),
    { ...PROJECT, protect: to("build", "When a session finishes, Moguri runs this project's installer build without asking.") }),
  text("project", "Installer command", P, { max: 1000, accepts: "a one-line command", empty: "no command" }, { read: project("repo", "installerCommand", "").read, write: ({ document }, value: string) => ({ ...document, repo: { ...document.repo, installerCommand: value || undefined } }) },
    { ...PROJECT, protect: named("Moguri runs this command on your computer to build an installer. Read it as you would a command you type yourself.") }),
  choice("project", "GitHub read access", P, choices(["public", "Public GitHub API"], ["gh-cli", "Your GitHub CLI account"]), project("repo", "githubAccess"),
    { ...PROJECT, protect: to("gh-cli", "Moguri reads this repository on GitHub with the account you signed in to with gh, including private data it can see.") }),
  folders("readOnlyFolders", "Read-only folders", "Agents in this project may write to the folder taken off this list, and change its files."),
  folders("deniedFolders", "Denied folders", "Agents in this project may open the folder taken off this list, read its files and send them to a model."),
  text("project", "Remote workspace path", P, { max: 4096, accepts: "an absolute path on the SSH host", pattern: "^/", empty: "no remote workspace" }, { read: ({ document }) => document.remotePath ?? "", write: ({ document }, value: string) => ({ ...document, remotePath: value || null }) },
    { ...PROJECT, protect: named("Agents in Remote sessions work in this folder on your SSH host, outside the Sandbox.") }),
  choice("project", "Play button script", P, scriptChoices, absentAs(project("repo", "runScript"), "none"), { ...PROJECT, protect: named("The play button runs this script's command on your computer.") }),
  choice("project", "Cleanup script", P, scriptChoices, absentAs(project("repo", "cleanupScript"), "none"), { ...PROJECT, protect: named("Moguri runs this script's command by itself before it removes a session.") }),
  text("project", "Project instruction override", P, { max: 65_536, multiline: true, empty: "no project instructions" }, wholeProject("instructions"), { ...PROJECT, protect: named(GUIDANCE_WARNING) }),
  toggle("project", "Enable Porto inventory", P, project("porto", "enabled"), PROJECT),
  text("project", "Porto project", P, { max: 128, empty: "no Porto project" }, project("porto", "project"), PROJECT),
  text("project", "Porto executable", P, { max: 4096, accepts: "a program name or path" }, project("porto", "executable"), { ...PROJECT, protect: "Moguri runs this program on your computer to read the Porto inventory." }),
  text("project", "Main branch", P, { max: 200, accepts: "a branch name", pattern: "^(?!-)\\S+$" }, project("repo", "mainBranch"), PROJECT),
  text("project", "Branch name pattern", P, { max: 200, accepts: "letters, digits, `.`, `_`, `/`, `-`, `{slug}` and `{id}`", pattern: "^[A-Za-z0-9._/{}-]+$" }, project("repo", "branchPattern"), PROJECT),
  number("project", "Preview port", P, { min: 1, max: 65_535, integer: true, empty: "no fixed port" }, wholeProject("port"), PROJECT),
  projectText("instructionsPath", "Instructions file"), projectText("mcpPath", "MCP file"), projectText("planPath", "Plan file"),
  toggle("project", "Override the tour prompt for this repository", P, { read: ({ document }) => document.repo.tourPrompt !== undefined, write: ({ document, context }, value: boolean) =>
    ({ ...document, repo: { ...document.repo, tourPrompt: value ? document.repo.tourPrompt ?? effectivePrTourPrompt(liveSnapshot(context).settings.values, document).slice(0, 8000) : undefined } }) }, PROJECT),
  text("project", "Repository tour prompt", P, { max: 8000, multiline: true }, { read: ({ document }) => { problem(document.repo.tourPrompt === undefined, "Turn on the tour prompt override for this repository first."); return document.repo.tourPrompt; },
    write: project("repo", "tourPrompt").write }, PROJECT),
  ...(["ciRetry", "conflictResolution"] as const).map((flag) => choice("project", PR_AUTOMATION_LABELS[flag], P, choices(["inherit", "Use the global default"], ["enabled", "On for this repository"], ["disabled", "Off for this repository"]), inherited(project("repo", flag)),
    { ...PROJECT, protect: to("enabled", "Moguri works on this repository's pull requests by itself, with billed model calls and pushes you did not start.") })),
  choice("project", "Push method for this project", P, [{ value: "inherit", label: "Use the global method" }, ...PUSH], inherited(project("repo", "pushMethod")), PROJECT),
  ...WORKFLOW_GUIDANCE_FIELDS.flatMap(({ key, label }) => [
    toggle("project", `Override ${label}`, P, { read: ({ document }) => document.guidance?.[key] !== undefined, write: ({ document, context }, value: boolean) =>
      ({ ...document, guidance: { ...document.guidance, [key]: value ? document.guidance?.[key] ?? liveSnapshot(context).settings.values.guidance?.[key] ?? "" : undefined } }) }, PROJECT),
    text("project", `Project ${label}`, P, { max: 65_536, multiline: true, empty: "no guidance for this project" }, { read: ({ document }) => { problem(document.guidance?.[key] === undefined, `Turn on "Override ${label}" for this project first.`); return document.guidance![key]; },
      write: ({ document }, value: string) => ({ ...document, guidance: { ...document.guidance, [key]: value } }) }, { ...PROJECT, protect: named(GUIDANCE_WARNING) }),
  ]),
  projectJson("defaults", "Project startup control overrides", "the new-session controls to override: `env`, `modelId`, `autonomy`, `automaticApprovals`, `budget`, `verbosity`",
    { protect: "This decides what new chats in this project start with, including whether they act without asking you, where they run and how much they may spend." }),
  projectJson("sandbox", "Project SendBox configuration (null inherits global)", "the fields of the SendBox configuration to change, or `null` to follow the global one", { protect: "This chooses the program, image and trust settings that keep Sandbox agents away from the rest of this computer. A wrong one can weaken that isolation." }),
  projectJson("scripts", "Project scripts", "a list of `{\"name\", \"command\"}`", { protect: gains("Project scripts are commands that run on your computer. Read each one as you would a command you type yourself.") }),
  structured("project", "Reviewed project MCP servers", P, { schema: ProjectSettingsSchema.properties.mcpServers, accepts: "a list of MCP servers, each with `name`, `enabled` and `transport`. Never a token", check: (value: ProjectSettings["mcpServers"], { context }) => {
    // The service keeps project servers apart from global ones by this prefix.
    const prefix = `p-${context.projectId!.slice(0, 8)}-`;
    return value.map((server) => server.id.startsWith(prefix) ? server : { ...server, id: `${prefix}${server.id}` });
  } }, wholeProject("mcpServers"), { ...PROJECT, protect: gains("An MCP server runs a program on your computer or connects to an outside service, and gives agents its tools.") }),
  // The project's board
  toggle("project", "Show Kanban in this project's sessions", boardScope, board("kanban", "visible"), PROJECT),
  choice("project", "Continue work from", boardScope, choices(["kanban", "Kanban cards"], ["github-issues", "Open GitHub issues"], ["github-prs", "Open GitHub pull requests"]), board("kanban", "source"), PROJECT),
  list("project", "Eligible Kanban phases", boardScope, { schema: BoardConfigSchema.properties.kanban.properties.phaseIds, accepts: "ids or names of board phases", check: (value: string[], { document }) => value.map((entry) => {
    const column = document.columns.find(({ id, name }) => id === entry || name.toLowerCase() === entry.toLowerCase());
    problem(!column || column.id === document.mergedColumnId, `"${entry}" is not a phase that work can continue from.`);
    return column!.id;
  }) }, board("kanban", "phaseIds"), PROJECT),
  list("project", "Ticket workflow", boardScope, { schema: BoardConfigSchema.properties.columns, accepts: "board phases, each with a `name`" }, { read: ({ document }) => document.columns, write: ({ document, context }, value: Board["columns"]) => {
    const gone = document.columns.filter((column) => !value.some((entry) => entry.id === column.id));
    for (const column of gone) problem(column.id === document.mergedColumnId || phaseHasIssues(context, column.id), `${column.name} still has tickets or receives merged ones, so it can't be removed.`);
    return { ...document, columns: value, kanban: { ...document.kanban, phaseIds: document.kanban.phaseIds.filter((id) => value.some((entry) => entry.id === id)) } };
  } }, PROJECT),
  choice("project", "Merged PR destination", boardScope, phases, { read: ({ document }) => document.mergedColumnId, write: ({ document }, value: string) => {
    problem(document.kanban.phaseIds.includes(value), "Work continues from that phase. Take it off \"Eligible Kanban phases\" first.");
    return { ...document, mergedColumnId: value, githubSync: { ...document.githubSync, phases: { ...document.githubSync.phases, done: value } } }; } }, PROJECT),
  toggle("project", "Sync from GitHub (read-only)", boardScope, wholeBoard("autoRefreshPrs"), PROJECT),
  toggle("project", "Import open issues and keep linked cards updated", boardScope, { read: ({ document }) => document.githubSync.importIssues, write: ({ document }, value: boolean) =>
    ({ ...document, githubSync: { ...document.githubSync, importIssues: value }, githubAccess: value ? "gh-cli" : document.githubAccess }) },
    { ...PROJECT, protect: on("Moguri reads this repository's issues with the account you signed in to with gh. Issue text from other people becomes cards that agents can work on.") }),
  ...(["backlog", "inProgress", "review", "done"] as const).map((state) => choice("project", `GitHub ${state} column`, boardScope, phases, githubPhase(state), PROJECT)),
  choice("project", "Linked-PR GitHub read access", boardScope, choices(["public", "Public GitHub API, no account"], ["gh-cli", "Your GitHub CLI account"]), wholeBoard("githubAccess"),
    { ...PROJECT, protect: to("gh-cli", "Moguri reads linked pull requests with the account you signed in to with gh, including private data it can see.") }),
  toggle("project", "Enable read-only Linear import for this project", boardScope, { read: ({ document }) => document.linear.enabled, write: ({ document }, value: boolean) => {
    problem(value && !document.linear.teamId, "Save the Linear team UUID first."); return { ...document, linear: { ...document.linear, enabled: value } }; } }, PROJECT),
  text("project", "Linear team UUID", boardScope, { max: 128, accepts: "letters, digits and hyphens", pattern: "^[A-Za-z0-9-]+$", empty: "no team" }, { read: ({ document }) => document.linear.teamId, write: ({ document }, value: string) => {
    problem(!value && document.linear.enabled, "Turn off Linear import for this project first."); return { ...document, linear: { ...document.linear, teamId: value } }; } }, PROJECT),

  { ...toggle("project", "Repository script trust", trustScope, direct<TrustDocument>()("trusted"), { ...PROJECT, protect: (_before, after, { document }) => after
      ? `Agents may run these exact scripts without the assessment each script gets first. ${document.preview?.warning ?? ""}`.trim() : null }),
    // The card lists what would be trusted, so approving it covers exactly the files the user could read.
    show: (value, state) => { const { preview, files } = state.document as TrustDocument;
      return !value ? "Not trusted" : preview ? [`${preview.files.length} scripts at commit ${preview.head}`, ...preview.files.map((file) => `${file.path}  sha256=${file.digest}`),
        ...(preview.excluded.length ? ["", "Not included:", ...preview.excluded.map((entry) => `${entry.path}  ${entry.reason}`)] : [])].join("\n") : `Trusted: ${files} existing scripts`; } },

  // Private package registries
  list("cache", "Registry", registryScope, { schema: Type.Array(DependencyRegistryConfigSchema), accepts: "private npm registries as `{\"name\", \"url\", \"packages\": [\"@scope/*\"], \"advisoryUrl\", \"sharePrivateMetadata\"}`. Never a token",
    check: (value: DependencyRegistryConfig[]) => { problem(new Set(value.map((entry) => entry.name)).size !== value.length, "Two registries have the same name. Rename one in Settings first."); return value; } },
    { read: ({ document }) => document, write: (_state, value: DependencyRegistryConfig[]) => value }, { protect: "Projects download the listed packages from this registry, and private package names can go to its advisory service. Saving a registry resets its token, so you enter it again in Settings." }),

  // Providers and models
  ...AGENT_HARNESSES.flatMap((entry) => [
    toggle("providers", `Enable ${entry.name}`, S, harness(entry, "enabled"), { protect: on(`Chats can use your installed ${entry.name} with your own sign-in. It makes its own model calls, which your plan or account pays for.`) }),
    text("providers", entry.executable, S, { max: 4096, accepts: words.absolute, empty: "the one found on PATH", check: absolute }, harness(entry, "executablePath"), { protect: `Moguri runs this program on your computer for every ${entry.name} chat.` }),
  ]),
  choice("providers", "Claude Agent transport", S, choices(["sdk", "Claude Agent SDK"], ["stream-json", "Claude Code stream-json protocol"]), profile("claudeAgent", "transport", "sdk", defaultClaudeAgentSettings())),
  toggle("providers", "Update Claude Code automatically", S, profile("claudeAgent", "autoUpdate", false, defaultClaudeAgentSettings()),
    { protect: on("Moguri runs your Claude Code's own update command by itself when a newer version is out and its own Claude Agent chats have finished.") }),
  toggle("providers", "Availability", providerScope, direct<{ on: boolean }>()("on"), { item: "the model provider's id" }),
  toggle("providers", "Enabled models and sources", modelScope, direct<{ enabled: boolean; source: string | null }>()("enabled"), { item: "the model's id" }),
  choice("providers", "Model source", modelScope, { from: "the id or provider name of one of the model's sources", list: ({ context }) => modelOf(context).offerings.map((offering) =>
    ({ value: offering.model.id, label: `${offering.model.name} (${offering.model.providerId ?? offering.model.id})`, blocked: offering.available ? null : "That source is not ready." })) },
    direct<{ enabled: boolean; source: string | null }>()("source"), { item: "the model's id", link: "Enabled models and sources" }),
  choice("providers", "Chat naming model", S, { from: "`automatic`, or a model id", list: (state) => [{ value: "automatic", label: "Automatic (chat's Env)" }, ...routable(state).map((model) => ({ value: model.id, label: model.name }))] },
    { read: ({ document }) => document.chatTitles?.modelId ?? "automatic", write: ({ document }, value: string) => ({ ...document, chatTitles: { ...TITLES, ...document.chatTitles, modelId: value === "automatic" ? null : value } }) }),
  choice("providers", "Review model", S, { from: "`none`, or a model id", list: (state) => [{ value: "none", label: "None: a review asks you to choose first" }, ...routable(state).map((model) => ({ value: model.id, label: model.name }))] },
    { read: ({ document }) => document.review?.model ?? "none", write: ({ document }, value: string) => ({ ...document, review: { model: value === "none" ? null : value } }) }),
  toggle("providers", "Summarize new chat topics automatically", S, profile("chatTitles", "enabled", true, TITLES)),
  toggle("providers", "Rename the chat when the topic changes", S, { read: ({ document }) => { problem(document.chatTitles?.enabled === false, "Turn on \"Summarize new chat topics automatically\" first."); return document.chatTitles?.refresh !== false; },
    write: profile("chatTitles", "refresh", true, TITLES).write }),
  structured("localModels", "Local model endpoints", S, { schema: SettingsSchema.properties.localModels, accepts: "a list of endpoints with `name`, `enabled`, `baseUrl`, `auth` and `models`. Never a key" }, wholeProfile("localModels"),
    { protect: gains("Chats that use these models send your prompts and code to the address set here. A paid or remote server can also cost money.") }),

  // Kupo
  choice("kupo", "kupo workflow", S, { from: "`auto`, `single`, `compound`", list: ({ document }) => [...choices(["auto", "Automatic (recommended)"], ["single", "Legacy: classifier with approved solvers"]), { value: "compound", label: "Legacy: reviewed Cascade / Critique in a worktree",
    blocked: document.kupo.workflow === "compound" ? null : "It needs at least one reviewed route, which you set up in Settings." }] }, { read: ({ document }) => document.kupo.workflow, write: ({ document }, value: string) => {
    const { enabled, classifierModelId, approvedModelIds, allowHosted, minimumConfidence } = document.kupo, pool = { enabled, classifierModelId, approvedModelIds, allowHosted, minimumConfidence };
    problem(value !== "auto" && approvedModelIds.length > 8, "The legacy engines accept at most eight models. Shorten Kupo's model list first.");
    if (value === document.kupo.workflow) return document;
    return { ...document, kupo: value === "auto" ? { ...defaultKupoSettings(), ...pool, lineageReviews: document.kupo.workflow === "single" ? [] : document.kupo.lineageReviews } : { ...pool, workflow: "single" } } as UserSettings;
  } }, { notice: () => "Changing the engine replaces the other engine's saved policy. Its on or off state, models and hosted-data choice are kept." }),
  toggle("kupo", "Enable automatic Kupo", S, kupo((policy) => policy.enabled, (_policy, enabled) => ({ enabled }))),
  toggle("kupo", "Enable kupo Single", S, { read: ({ document }) => { engine("single", "Legacy: classifier")(document); return document.kupo.enabled; }, write: profile("kupo", "enabled").write }),
  toggle("kupo", "Allow hosted or network routing data", S, profile("kupo", "allowHosted"), { protect: on("Kupo may send your prompts and code to hosted or network models to decide where a request goes, not only to the model that answers. Those calls can cost money.") }),
  toggle("kupo", "Enable automatic Kupo compaction", S, kupo((policy) => policy.autoCompaction?.enabled ?? defaultKupoCompaction().enabled, (policy, enabled) => ({ autoCompaction: { ...defaultKupoCompaction(), ...policy.autoCompaction, enabled } }))),
  choice("kupo", "Kupo decision model", decisionScope, { from: "`automatic`, or the id of a model that can decide", list: ({ document }) => [{ value: "automatic", label: "Automatic (Kupo picks from its own pool)" }, ...document.models.map((model) => ({
    value: model.modelId, label: `${model.name} (${model.location})`, blocked: model.environments.length ? null : model.reason ?? "It is not available in this profile.", notice: model.warning?.message ?? null }))] },
    { read: ({ document }) => automaticKupo(document.values).decisionModelId ?? "automatic", write: ({ document }, value: string) => ({ ...document, values: { ...document.values, kupo: { ...automaticKupo(document.values), decisionModelId: value === "automatic" ? null : value } } }) }),
  toggle("kupo", "Use every enabled model", S, { read: ({ document }) => !automaticKupo(document).approvedModelIds.length, write: (state, value: boolean) => {
    const ids = value ? [] : routable(state).map((model) => model.id);
    problem(!value && !ids.length, "Connect a model provider first, so there are models to choose from.");
    return { ...state.document, kupo: { ...automaticKupo(state.document), approvedModelIds: ids } };
  } }),
  list("kupo", "Models", S, { schema: AutomaticKupoSettingsSchema.properties.approvedModelIds, accepts: "ids of the models Kupo may use", check: (value: string[], state) => {
    problem(!value.length, "Kupo needs at least one model. Turn on \"Use every enabled model\" to use them all."); return approvedModels(value, state); } },
    { read: ({ document }) => { const ids = automaticKupo(document).approvedModelIds; problem(!ids.length, "Kupo uses every enabled model. Turn off \"Use every enabled model\" first."); return ids; }, write: profile("kupo", "approvedModelIds").write }),
  choice("kupo", "kupo classifier", S, { from: "`none`, or a model id", list: (state) => [{ value: "none", label: "None" }, ...routable(state).map((model) => ({ value: model.id, label: model.name }))] }, singleKupo),
  number("kupo", "Classifier confidence threshold", S, { min: 0, max: 1, integer: false }, profile("kupo", "minimumConfidence")),
  list("kupo", "Approved solvers", S, { schema: Type.Array(Type.String({ minLength: 1 }), { maxItems: 8, uniqueItems: true }), accepts: "ids of up to eight models", check: approvedModels },
    { read: ({ document }) => { engine("single", "Legacy: classifier")(document); return document.kupo.approvedModelIds; }, write: profile("kupo", "approvedModelIds").write }),
  toggle("kupo", "Enable Cascade", S, kupoWorkflow("cascade")), toggle("kupo", "Enable Critique", S, kupoWorkflow("critique"), { protect: on("One request can call a second model to review the first, and each call is billed.") }), toggle("kupo", "Enable Council", S, kupoWorkflow("council"), { protect: on("One request can call three to five models, and each call is billed.") }),
  choice("kupo", "Council size", S, choices(["3", "3 models"], ["4", "4 models"], ["5", "5 models"]), kupo((policy) => String(workflows(policy).council.size), (policy, size) => ({ workflows: { ...workflows(policy), council: { ...workflows(policy).council, size: Number(size) as 3 | 4 | 5 } } })),
    { protect: "Each Council request calls this many models, and each call is billed." }),
  structured("kupo", "Advanced automatic routing policy", S, { schema: AutomaticKupoSettingsSchema, accepts: "the fields of Kupo's automatic policy to change, such as `workflows`" }, kupoPolicy("auto"), { protect: "This is Kupo's whole routing policy: which models it may call, whether your data may go to hosted models, and how many billed calls one request can make." }),
  structured("kupo", "Complete compound routing policy", S, { schema: CompoundSettingsSchema, accepts: "the fields of the compound policy to change" }, kupoPolicy("compound"), { protect: "This is Kupo's whole routing policy: which models it may call, whether your data may go to hosted models, and how many billed calls one request can make." }),
  structured("decisions", "Decision provider policy", S, { schema: SettingsSchema.properties.decisions, accepts: "the fields of the decision provider policy to change" }, wholeProfile("decisions"), { protect: "Decision providers can approve an agent's tool calls in your place. This changes which calls they may approve." }),

  // GitHub and Git
  text("github", "Branch name prefix", S, { max: 60, accepts: "a prefix such as `yourname/`", pattern: BRANCH_PREFIX_PATTERN, empty: "no prefix" }, { read: ({ document }) => document.git?.branchPrefix ?? "", write: ({ document }, value: string) => ({ ...document, git: { ...document.git, branchPrefix: value || undefined } }) }),
  choice("github", "Push method", S, PUSH, absentAs(profile("git", "pushMethod"), "ssh")),
  toggle("github", "Wrap up when a request finishes", S, profile("wrapUp", "enabled", DEFAULT_SESSION_LIFECYCLE.enabled, DEFAULT_SESSION_LIFECYCLE), { protect: on("After each request Moguri keeps going by itself to commit, push and open a pull request, with billed model calls.") }),
  toggle("github", "Follow up on new reviews and failed CI", S, profile("wrapUp", "followUps", DEFAULT_SESSION_LIFECYCLE.followUps, DEFAULT_SESSION_LIFECYCLE), { protect: on("Moguri starts billed work by itself when a review or a failed check arrives, and acts on text other people wrote on GitHub.") }),
  toggle("github", "Suggest skill improvements", S, profile("evolution", "enabled")),
  toggle("github", "Detach pull requests when they merge", S, profile("interactions", "detachMergedPrs", false)),
  ...(["ciRetry", "conflictResolution"] as const).map((flag) => toggle("github", PR_AUTOMATION_LABELS[flag], S, profile("prAutomation", flag, DEFAULT_PR_AUTOMATION[flag], DEFAULT_PR_AUTOMATION),
    { protect: on("Moguri works on your pull requests by itself, with billed model calls and pushes you did not start.") })),
  text("github", "PR tour prompt", S, { max: 8000, multiline: true, empty: "Moguri's own prompt" }, { read: ({ document }) => document.prTour?.prompt ?? DEFAULT_PR_TOUR_PROMPT, write: ({ document }, value: string) => ({ ...document, prTour: value && value !== DEFAULT_PR_TOUR_PROMPT ? { prompt: value } : undefined }) }),

  // Integrations
  structured("mcpServers", "Configured MCP servers", S, { schema: SettingsSchema.properties.mcpServers, accepts: "a list of MCP servers, each with `name`, `enabled` and `transport`. Never a token" }, wholeProfile("mcpServers"),
    { protect: gains("An MCP server runs a program on your computer or connects to an outside service, and gives agents its tools.") }),
  list("mcpServers", "Tool preference order", S, { schema: ToolPreferencesSchema.properties.order, accepts: `all four of ${toolMethods.map((method) => `\`${method.id}\``).join(", ")}, first choice first` }, { read: ({ document }) => effectiveToolPreferences(document.toolPreferences).order, write: ({ document }, value: never) => ({ ...document, toolPreferences: { order: value } }) }),
  toggle("sql", "Use this daemon", S, { read: ({ document }) => document.integrations?.sql.enabled ?? false, write: ({ document }, enabled: boolean) => ({ ...document, integrations: { ...document.integrations, sql: { endpoint: SQL_ENDPOINT, ...document.integrations?.sql, enabled } } }) },
    { protect: on("Agents can query the databases this daemon serves.") }),
  text("sql", "SQL daemon endpoint", S, { max: 2048, accepts: "an HTTPS origin, or http:// on this computer", check: (value) => reasoned(() => sqlEndpoint(value)).origin }, { read: ({ document }) => document.integrations?.sql.endpoint ?? SQL_ENDPOINT,
    write: ({ document }, endpoint: string) => ({ ...document, integrations: { ...document.integrations, sql: { enabled: false, ...document.integrations?.sql, endpoint } } }) }, { protect: "Moguri sends agents' database queries to this address." }),
  toggle("stainless", "Use Stainless", S, stainless("enabled"), { protect: on("Agents can open pages and act on them in the Stainless browser.") }),
  text("stainless", "Stainless app location", S, { max: 4096, accepts: "the absolute path of the Stainless `.app`", empty: "the usual place", check: (value) => { const path = absolute(value); problem(!path.endsWith(".app"), "Choose the Stainless .app."); return path; } }, stainless("appPath"), { protect: named("Moguri runs this app on your computer.") }),

  // Phone
  toggle("phone", "Let paired phones reach Moguri", phoneScope, { read: ({ document }) => document.enabled, write: ({ document }, value: boolean) => { problem(value && !document.allowedLogins.length, "Add the Tailscale login that may connect first."); return { ...document, enabled: value }; } },
    { protect: on("Paired phones with an allowed Tailscale login can read your chats and send prompts to agents on this computer.") }),
  toggle("phone", "Let paired phones use session terminals", phoneScope, direct<Phone>()("terminals", false), { protect: on("A paired phone can open a session's terminal, read it and type commands that run on this computer as you.") }),
  toggle("phone", "Notify paired phones", phoneScope, direct<Phone>()("notifications", false), { protect: on("Notifications leave this computer through your phone's push service.") }),
  list("phone", "Allowed Tailscale logins", phoneScope, { schema: PhoneGatewaySettingsSchema.properties.allowedLogins, accepts: "Tailscale logins such as `you@example.com`", check: (value: string[], { document }) => {
    problem(value.some((login) => !/^[^\s@]+@[^\s@]+$/.test(login)), "Enter a login such as you@example.com."); problem(!value.length && document.enabled, "Turn off phone access before removing the last login."); return value; } },
    direct<Phone>()("allowedLogins"), { protect: gains("People signed in to Tailscale with these logins may pair a phone, read your chats and send prompts to agents on this computer.") }),
  number("phone", "Phone gateway port", phoneScope, { min: 1024, max: 65_535, integer: true }, direct<Phone>()("port")),

  // Permissions
  choice("permissions", "Default tool permission", S, choices(["ask", "Ask"], ["deny", "Deny"]), profile("permissions", "defaultDecision", "ask"), { protect: to("ask", "A tool call no rule covers is no longer refused: Moguri asks you, and one click lets it run.") }),
  choice("permissions", "Default autonomy", S, [{ value: "inherit", label: "Use the shared default" }, ...autonomyValues.map((value) => ({ value, label: autonomyLabel(value) }))], startup<string>("profile", (values) => values.autonomy ?? "inherit", (value) => value === "inherit" ?
    defaults("profile", {}, ["autonomy", "automaticApprovals"]) : defaults("profile", { autonomy: value as NonNullable<ControlDefaults["autonomy"]>, automaticApprovals: value === "Autopilot" || value === "Autopilot Max" })), { protect: (_before, after) => AUTONOMY_WARNING[String(after)] ?? null }),
  choice("permissions", "Global allowed environments", policyScope, choices(["all", "Local, Sandbox and Remote"], ["protected", "Sandbox and Remote"], ["sandbox", "Sandbox only"], ["remote", "Remote only"]), {
    read: ({ document }) => (Object.keys(ENVIRONMENTS) as EnvironmentChoice[]).find((key) => same([...ENVIRONMENTS[key]].sort(), [...document.allowedEnvs].sort())) ?? document.allowedEnvs.join(", "),
    write: (_state, value: EnvironmentChoice) => ({ allowedEnvs: [...ENVIRONMENTS[value]] }) }, { protect: (_before, after) => after === "sandbox" ? null : "This applies to every profile. Local lets agents run on this computer without a sandbox around them; Remote runs them on your SSH host." }),
  list("permissions", "Local website allowlist", websiteScope, { schema: Type.Array(Type.Object({ site: Type.String({ minLength: 1, maxLength: 4096 }), scope: WebScopeSchema }, { additionalProperties: false }), { maxItems: 500 }),
    accepts: "sites as `{\"site\": \"docs.example.com\", \"scope\": {\"kind\": \"global\"}}`; a scope can also be `{\"kind\": \"project\", \"projectId\"}`", check: allowed }, direct<{ sites: AllowedSite[] }>()("sites"),
    { protect: gains("Agents on this computer may read these websites without asking you. A page's text can try to steer an agent.") }),
  structured("permissions", "Tool and exact-command permissions", S, { schema: permissionSchema, accepts: "`tools` as `{\"tool\", \"decision\", \"pathPrefix\"}` and `commands` as `{\"command\", \"decision\"}`" }, permissionRules,
    { protect: "A rule set to allow lets agents use that tool or run that exact command without asking you, in every chat." }),
  toggle("sendbox", "Check public SendBox releases at startup and every four hours", S, profile("sandboxManagement", "automaticUpdates", null, defaultSandboxManagement())),
  toggle("sendbox", "Prepare private session workspaces automatically", S, profile("sandboxManagement", "automaticWorkspaces", null, defaultSandboxManagement())),
  toggle("sendbox", "Allow the selected model provider's HTTPS endpoint and DNS aliases", S, profile("sandboxManagement", "automaticProviderNetwork", null, defaultSandboxManagement()), { protect: on("The Sandbox may reach your model provider over the network by itself.") }),
  structured("sendbox", "SendBox configuration", S, { schema: SettingsSchema.properties.sandbox, accepts: "the fields of the SendBox configuration to change" }, wholeProfile("sandbox"), { protect: "This chooses the program, image and trust settings that keep Sandbox agents away from the rest of this computer. A wrong one can weaken that isolation." }),
  structured("remote", "SSH target (null disables)", S, { schema: Type.Union([RemoteTargetSchema, Type.Null()]), accepts: "the SSH target's fields to change, or `null` to turn it off. Never a key or password" }, wholeProfile("remote"), { protect: named("Remote sessions run agents, tools and model calls on this SSH host, outside the Sandbox.") }),
  toggle("subagents", "Enable read-only subagents", S, profile("subagents", "enabled"), { protect: on("A chat can start extra model calls by itself, and each one is billed.") }),
  choice("subagents", "Maximum parallel children", S, choices(["1", "1"], ["2", "2"]), { read: ({ document }) => String(document.subagents.maxParallel), write: ({ document }, value: string) => ({ ...document, subagents: { ...document.subagents, maxParallel: Number(value) } }) }),
  toggle("scripts", "Let the agent approve scripts with download or decode findings", S, profile("scriptReview", "acceptScannerRisk", false), { protect: on("Scripts that download and run code, install packages or decode hidden content can run on the agent's own \"safe\" verdict, without your review.") }),
  toggle("scripts", "Let models propose skills, scripts and style knowledge for your review", S, profile("evolution", "enabled")),

  // Sessions
  choice("startup", "Global default model", S, { from: "`last-used`, `none`, or a model id", list: (state) => [...choices(["last-used", "Last selected model and thinking effort"], ["none", "No selected model"]), ...modelChoices(state)] },
    startup<string>("global", (values) => Object.hasOwn(values, "modelId") ? values.modelId ?? "none" : "last-used", (value, settings) => value === "last-used" ? defaults("global", {}, ["modelId", "modelOptions"]) :
      defaults("global", { modelId: value === "none" ? null : value, ...(value === "kupo" ? { kupoMode: settings.startup.global.kupoMode ?? "balanced" } : {}) }, ["modelOptions"]))),
  choice("startup", "Global default Kupo mode", S, modeChoices("global"), startup<never>("global", (values) => values.kupoMode ?? "Saved policy", (kupoMode) => defaults("global", { kupoMode }, ["modelOptions"]))),
  choice("startup", "Global default thinking effort", S, effortChoices("global"), effort("global")),
  choice("startup", "Default model", S, { from: "`inherit`, `none`, or a model id", list: (state) => [...choices(["inherit", "Use shared global / last selected model"], ["none", "No selected model"]), ...modelChoices(state)] },
    startup<string>("profile", (values) => Object.hasOwn(values, "modelId") ? values.modelId ?? "none" : "inherit", (value, settings) => value === "inherit" ? defaults("profile", {}, ["modelId"]) :
      defaults("profile", { modelId: value === "none" ? null : value, ...(value === "kupo" ? { kupoMode: settings.startup.profile.kupoMode ?? settings.startup.global.kupoMode ?? "balanced", modelOptions: {} } : {}) }))),
  choice("startup", "Default Kupo mode", S, modeChoices("profile"), startup<string>("profile", (values) => values.kupoMode ?? "inherit", (value) => value === "inherit" ? defaults("profile", {}, ["kupoMode"]) : defaults("profile", { kupoMode: value as never }, ["modelOptions"]))),
  choice("startup", "Default thinking effort", S, effortChoices("profile"), effort("profile")),
  choice("startup", "Default response verbosity", S, choices(["inherit", "Use the shared default"], ["dry", "Dry"], ["minimal", "Minimal"], ["balanced", "Balanced"], ["detailed", "Detailed"]),
    startup<string>("profile", (values) => values.verbosity ?? "inherit", (value) => value === "inherit" ? defaults("profile", {}, ["verbosity"]) : defaults("profile", { verbosity: value as never }))),
  structured("startup", "Global and current-profile startup defaults", S, { schema: SettingsSchema.properties.startup, accepts: "`global` and `profile`, each with the new-session controls to change" }, wholeProfile("startup"),
    { protect: "This decides what new chats start with, including whether they act without asking you, where they run and how much they may spend." }),
  choice("interactions", "Scheduling in an idle chat", S, choices(["ask", "Ask"], ["send", "Send now"], ["schedule", "Schedule"]), profile("interactions", "idleScheduleAction", "ask"), { protect: to("send", "A prompt you schedule in an idle chat is sent right away, without asking.") }),
  choice("interactions", "Interrupted chats after a restart", S, choices(["ask", "Ask"], ["always", "Continue them all"]), profile("interactions", "continueInterrupted", "ask"), { protect: to("always", "After a restart, every interrupted chat continues by itself, with billed model calls.") }),
  toggle("interactions", "Ask before attaching content from a session", S, profile("interactions", "confirmSessionAttachments"), { protect: off("Content from one chat goes into another, and to its model, without asking you.") }),
  toggle("interactions", "Ask before closing the terminal pane", S, profile("interactions", "confirmTerminalClose"), { protect: off("Closing the terminal pane ends what runs in it without asking you.") }),
  toggle("interactions", "Confirm before detaching a child session", S, profile("interactions", "confirmSessionDetach", true), { protect: off("A child session is detached without asking you.") }),
  toggle("interactions", "Ask before importing a repository a chat wrote code in", S, profile("interactions", "confirmRepositoryImport", true), { protect: off("A repository a chat wrote code in is added as a project without asking you.") }),
  toggle("interactions", "Allow Sandbox model retries from the saved workspace snapshot", S, profile("interactions", "nativeRetryRestaging", false), { protect: on("Moguri retries a failed Sandbox model call by itself from the saved copy of your files. Each retry can be billed.") }),
  toggle("interactions", "Send the next queued prompt when a turn finishes", S, profile("interactions", "autoSendQueue", true)),
  toggle("interactions", "Continue a chat when its usage limit resets", S, profile("interactions", "continueAfterLimit", true)),
  choice("worktrees", "Where sessions work", S, choices(["home", "Worktrees in your Moguri folder"], ["repository", "Worktrees inside the repository"], ["direct", "Work directly in the repository"]), workspace("mode", "home"),
    { protect: to("direct", "Agents work directly in your own checkout, where they can change your uncommitted work.") }),
  text("worktrees", "Worktrees folder", S, { max: 4096, accepts: words.absolute, empty: "the default folder", check: absolute }, workspace("worktreesFolder", "")),
  number("worktrees", "Remove unused worktrees after this many days", S, { min: 0, max: 3650, integer: true, unit: "days" }, workspace("staleWorktreeDays", DEFAULT_STALE_WORKTREE_DAYS)),
  toggle("worktrees", "Give each session a temporary folder", S, workspace("scratch", true)),
  number("video", "Frames sampled per second of video", S, { min: 0.1, max: 30, integer: false }, video("fps", DEFAULT_VIDEO_FPS)),
  number("video", "Most frames sampled from one video", S, { min: 1, max: 600, integer: true }, video("maxFrames", DEFAULT_VIDEO_MAX_FRAMES)),
  toggle("video", "Transcribe the video's audio", S, video("transcribeAudio", true)),
  toggle("retention", "Prevent idle sleep while this profile has work running", S, profile("lifecycle", "keepAwake", false, LIFECYCLE)),
  number("retention", "Keep-awake tail minutes", S, { min: 0, max: 1440, integer: true, unit: "minutes" }, profile("lifecycle", "tailMinutes", LIFECYCLE.tailMinutes, LIFECYCLE)),
  choice("retention", "When archiving a session with subsessions", S, choices(["ask", "Ask"], ["archive", "Archive them too"], ["detach", "Detach them"]), absentAs(profile("retention", "archiveChildren"), "ask")),
  choice("retention", "When deleting a session with subsessions", S, choices(["ask", "Ask"], ["delete", "Delete them too"], ["detach", "Detach them"]), absentAs(profile("retention", "deleteChildren"), "ask"),
    { protect: to("delete", "Deleting a session also deletes its subsessions permanently, without asking about them.") }),
  confirmation("confirmArchive", "Confirm before archiving a session", "archives a session"), confirmation("confirmDelete", "Confirm before deleting a session", "permanently deletes a session"),
  confirmation("confirmBulkArchive", "Confirm before archiving multiple sessions", "archives several sessions at once"), confirmation("confirmBulkDelete", "Confirm before deleting multiple sessions", "permanently deletes several sessions at once"),
  toggle("retention", "Remove pushed worktrees and branches when archiving", S, profile("retention", "archiveBranchCleanup", true)),
  ...retention("Archive completed sessions", "Completed archive days", "archiveCompleted", "archiveAfterDays"),
  ...retention("Archive sessions whose pull request merged", "Merged archive days", "archiveMerged", "archiveMergedAfterDays"),
  ...retention("Delete archived sessions", "Archived retention days", "deleteArchived", "afterDays", DELETES),
  toggle("retention", "Keep my answers to questions as artifacts", S, profile("artifacts", "retainAnswers")),
  toggle("retention", "Limit session worktrees to a virtual disk", diskScope, { read: ({ document }) => document.sizeGiB !== null, write: ({ document }, value: boolean) => ({ sizeGiB: value ? document.sizeGiB ?? DISK_GIB : null }) }),
  choice("retention", "Virtual disk size", diskScope, VIRTUAL_DISK_SIZES_GIB.map((size) => ({ value: String(size), label: `${size} GB` })), {
    read: ({ document }) => { problem(document.sizeGiB === null, "Turn on \"Limit session worktrees to a virtual disk\" first."); return String(document.sizeGiB); }, write: (_state, value: string) => ({ sizeGiB: Number(value) }) }),
  toggle("compaction", "Compact long chats automatically", S, compaction("automatic")),
  choice("compaction", "Start compacting at", S, [50, 60, 70, 75, 80, 90].map((percent) => ({ value: String(percent / 100), label: `${percent}% of the working window` })), numeric(compaction("triggerFraction"))),
  choice("compaction", "Token ceiling", S, [...[100_000, 200_000, 400_000].map((tokens) => ({ value: String(tokens), label: `Start by ${tokens.toLocaleString("en-US")} tokens` })), { value: "none", label: "No ceiling" }], numeric(compaction("triggerTokens"))),
  choice("compaction", "Keep recent turns", S, [1, 2, 3, 4, 5].map((turns) => ({ value: String(turns), label: `${turns} ${turns === 1 ? "turn" : "turns"}` })), numeric(compaction("keepRecentTurns"))),
  choice("compaction", "Summary length", S, [1024, 2048, 4096].map((tokens) => ({ value: String(tokens), label: `Up to ${tokens.toLocaleString("en-US")} tokens` })), numeric(compaction("outputTokens"))),
  toggle("budgets", "Estimate costs from each model's provider API prices", S, profile("budgets", "providerEstimates", true), { protect: off("Costs are no longer estimated from provider prices, so spending is harder to see and USD limits need a price you set yourself.") }),
  toggle("budgets", "Use API-price estimates for USD limits (not exact billing caps)", S, { read: ({ document }) => { problem(document.budgets.providerEstimates === false, "Turn on cost estimates first."); return document.budgets.useProviderRatesForLimits === true; },
    write: profile("budgets", "useProviderRatesForLimits").write }, { protect: `USD limits then count estimated prices, which can differ from your bill. ${BUDGET_WARNING}` }),
  structured("budgets", "Budget wind-down policy", S, { schema: SettingsSchema.properties.winddown, accepts: "the fields of the wind-down policy to change" }, wholeProfile("winddown"), { protect: "This reserves part of a budget for one more billed model call when a limit is near." }),
  structured("budgets", "Budget model estimates", S, { schema: SettingsSchema.properties.budgets, accepts: "`rates` as `{\"modelId\", \"inputUsdPerMillion\", \"outputUsdPerMillion\", \"effectiveAt\", \"source\": \"user-estimate\"}`, and `maxPriceAgeDays`" }, wholeProfile("budgets"),
    { protect: "USD limits use these prices. A price that is too low lets chats spend more than the limit says." }),
  structured("budgets", "Current-profile hard policy", profileBudgetScope, budgetRules, budget, { protect: budgetWarning("in this profile") }),
  structured("budgets", "Global hard policy", globalBudgetScope, budgetRules, budget, { protect: budgetWarning("across every profile") }),

  // Agent
  text("instructions", "Global user guidance", S, { max: 65_536, multiline: true, empty: "no guidance" }, wholeProfile("instructions"), { protect: named(GUIDANCE_WARNING) }),
  ...GUIDANCE_GROUPS.flatMap((group) => group.fields.map(({ key, label }) => text("instructions", label, S, { max: 65_536, multiline: true, empty: "no guidance" }, guidance(key), { protect: named(GUIDANCE_WARNING) }))),
  text("instructions", "Instructions repository", applicationScope, { max: 2048, accepts: "a Git repository address", empty: "no repository" }, instructionsSource("repository"), { protect: INSTRUCTIONS_WARNING }),
  text("instructions", "Instructions branch or tag", applicationScope, { max: 200, accepts: "a branch or tag", pattern: sourcePattern("ref"), empty: "the default branch" }, instructionsSource("ref"), { protect: INSTRUCTIONS_WARNING }),
  text("instructions", "Instructions file", applicationScope, { max: 1024, accepts: "a path inside the repository", pattern: sourcePattern("path"), empty: "the usual file" }, instructionsSource("path"), { protect: INSTRUCTIONS_WARNING }),
  text("systemPrompt", "Editable system prompt", S, { max: 65_536, multiline: true }, wholeProfile("systemPrompt"), { protect: SYSTEM_PROMPT_WARNING }),
  toggle("skills", "All skills", skillScope, direct<{ on: boolean }>()("on"), { item: "the skill's name", protect: on("This skill's text is added to the agent's instructions when it is used. It grants no tools by itself.") }),
  list("skills", "Skill gateway", S, { schema: SettingsSchema.properties.skillSources, accepts: "sources as `{\"name\", \"enabled\", \"kind\": \"local\", \"path\"}` or `{\"name\", \"enabled\", \"kind\": \"remote\", \"url\"}`" }, wholeProfile("skillSources", []),
    { protect: gains("Skills from these places are offered to agents as instructions. Whoever can change a source can change what agents are told.") }),
  toggle("memory", "Enable repository indexing and search", S, profile("memory", "enabled")),
  toggle("memory", "Add relevant source snippets to model context", S, profile("memory", "useInContext")),
  toggle("memory", "Add reviewed Sky/Terra/Glacier knowledge to model context", S, profile("memory", "useTieredContext", false)),

  // Interface
  choice("appearance", "Theme", S, choices(["dark", "Dark"], ["light", "Light"], ["system", "System"]), profile("appearance", "theme")),
  choice("appearance", "Clock", S, choices(["12h", "12-hour"], ["24h", "24-hour"]), profile("interactions", "clock", "12h")),
  choice("appearance", "Color palette", S, themePalettes.map((palette) => ({ value: palette.id, label: palette.name })), profile("appearance", "palette", "moguri")),
  structured("appearance", "Customize color mode", S, { schema: SettingsSchema.properties.appearance.properties.custom, accepts: "the colors to change, such as `{\"dark\": {\"accent\": \"#7fd1ae\"}}`", check: (value: NonNullable<UserSettings["appearance"]["custom"]>, { document }) => {
    const errors = appearanceErrors({ ...document.appearance, custom: value }); problem(errors.length, errors.join(" ")); return value; } }, profile("appearance", "custom")),
  shortcut("accessibility", "Commands shortcut", shortcutKey("commands")), shortcut("accessibility", "Terminal copy shortcut", shortcutKey("terminalCopy")), shortcut("accessibility", "Open Moguri shortcut", shortcutKey("openApp")),
  shortcut("accessibility", "Voice shortcut", profile("voice", "shortcut", VOICE_SHORTCUT)),
  toggle("voice", "Enable voice dictation", S, { read: ({ document }) => document.voice.enabled !== false && (document.voice.enabled === true || Boolean(document.voice.model)), write: ({ document }, enabled: boolean) => {
    problem(!document.voice.model, enabled ? "Turning on dictation with Moguri's own model downloads it and asks you to accept its license. Do that in Settings." : "Turning off dictation with Moguri's own model also deletes the model. Do that in Settings.");
    return { ...document, voice: { ...document.voice, enabled } };
  } }, { protect: on("Moguri may use your microphone when you dictate.") }),
  toggle("voice", "Prepare microphone while composer is focused", S, { read: profile("voice", "standby", false).read, write: (state, value: never) => { problem(state.document.voice.enabled === false, "Turn on voice dictation first."); return profile("voice", "standby").write(state, value); } },
    { protect: on("The microphone is open whenever a composer has focus, before you start dictating.") }),
  choice("voice", "Voice input device", S, { from: "`default`. Other microphones are chosen in Settings, which lists the ones connected now", list: ({ document }) => [{ value: "default", label: "System default microphone" },
    ...(document.voice.inputDeviceId && document.voice.inputDeviceId !== "default" ? [{ value: document.voice.inputDeviceId, label: "The saved microphone" }] : [])] }, profile("voice", "inputDeviceId", "default")),
  toggle("voice", "Hold dictation shortcut to talk", S, { read: ({ document }) => (document.voice.shortcutMode ?? "toggle") === "hold", write: ({ document }, value: boolean) => ({ ...document, voice: { ...document.voice, shortcutMode: value ? "hold" as const : "toggle" as const } }) }),
  text("voice", "Dictation language", S, { max: 16, accepts: "`auto`, or a language code such as `en-US`", pattern: "^(?:auto|[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*)$" }, profile("voice", "language")),
  choice("voice", "Native speech backend", S, choices(["auto", "Automatic"], ["cpu", "CPU"], ["metal", "Metal"]), profile("voice", "backend")),
  toggle("notifications", "Show in-app attention dots and icons", S, profile("notifications", "inApp")),
  toggle("notifications", "Show OS banners when Moguri is in the background", S, profile("notifications", "os")),
  toggle("notifications", "Include session title and message preview in OS banners and phone notifications", S, profile("notifications", "previewContent"), { protect: on("Chat titles and message text appear in banners and on your lock screen, and are sent to paired phones.") }),
  toggle("notifications", "Play a sound: needs attention", S, sound("needsInputSound", "enabled")), choice("notifications", "Needs attention sound", S, soundChoices, sound("needsInputSound", "id")),
  toggle("notifications", "Play a sound: session completed", S, sound("completedSound", "enabled")), choice("notifications", "Session completed sound", S, soundChoices, sound("completedSound", "id")),
  toggle("notifications", "Play application sounds while Moguri is focused", S, profile("notifications", "soundWhileFocused", true)),
  ...(EXPERIMENTS as readonly Experiment[]).filter((experiment) => !experiment.service).map((experiment) => toggle("experimental", experiment.title, experimentScope(experiment.id), direct<{ on: boolean }>()("on"))),
  toggle("experimental", "One chat", S, withoutEmpty(absentAs(profile("experiments", "oneChat"), false), "experiments"), { protect: on("Moguri starts work in any imported project without asking you first, and the window shows one chat instead of your sidebar.") }),
];
