import { readGuide, saveGuide, type GuideState } from "./guide.ts";
import {
  BoardConfigSchema, SettingsSchema, ProjectSettingsSchema, defaultBoard, defaultProjectConfiguration, githubSyncSettings, kanbanPreferences,
  type BoardConfig, type BudgetLimit, type KupoDecisionModel, type ModelCatalogueEntry, type OtlpInput, type PhoneGatewaySettings, type Project, type ProjectSettings,
  type DependencyRegistryConfig, type DependencyRegistryPreview, type RepositoryTrustPreview, type Snapshot, type UserSettings, type WebAllowance, type WorkspaceFolder,
} from "@moguri-dev/sdk";
import type { TSchema } from "typebox";
import { SettingProblem, same, saved, schemaReason, type AskContext, type SettingScope } from "./ask-moguri-setting.ts";
import { readAutoRemoveMissing, saveAutoRemoveMissing } from "./missing-projects.ts";

/** Where each setting is saved: one scope per command Settings uses. Every save carries the revision that was read. */

/** The newest snapshot of the profile the card belongs to. */
export const liveSnapshot = ({ sdk, snapshot }: AskContext): Snapshot => {
  const latest = sdk.getState().snapshot;
  return latest && latest.profileId === snapshot.profileId ? latest : snapshot;
};
function valid<T>(schema: TSchema, value: T): T {
  const reason = schemaReason(schema, value);
  if (reason) throw new SettingProblem(`Settings does not accept that value: ${reason}`);
  return value;
}
function named<T>(entries: readonly T[], item: string | undefined, names: (entry: T) => readonly string[], what: string): T {
  if (!item) throw new SettingProblem(`Moguri did not say which ${what} this is for.`);
  const wanted = item.trim().toLowerCase(), exact = entries.find((entry) => names(entry)[0] === item);
  const matches = exact ? [exact] : entries.filter((entry) => names(entry).some((name) => name.toLowerCase() === wanted));
  if (matches.length !== 1) throw new SettingProblem(matches.length ? `More than one ${what} is called "${item}".` : `There is no ${what} called "${item}".`);
  return matches[0]!;
}
const shown = (text: string) => text.replace(/[^\p{L}\p{N} ._/@:~-]/gu, "").slice(0, 80);
/** The project a proposal names by id, name or folder. */
export function projectNamed(snapshot: Snapshot, wanted: string | undefined): Project {
  return named(snapshot.projects, wanted === undefined ? undefined : shown(wanted), (project) => [project.id, project.name, project.path], "project");
}
const projectOf = (context: AskContext): Project => {
  const project = liveSnapshot(context).projects.find((entry) => entry.id === context.projectId);
  if (!project) throw new SettingProblem("Moguri did not say which project this is for.");
  return project;
};

export const settingsScope: SettingScope<UserSettings> = {
  live: true,
  read: (context) => { const { values, revision } = liveSnapshot(context).settings; return { document: values, revision }; },
  // A changed system prompt needs the same acknowledgement Settings asks for; its card has asked twice by now.
  save: ({ sdk }, next, current) => sdk.settings.update(valid(SettingsSchema, next), current.revision, next.systemPrompt !== current.document.systemPrompt),
};
/** The profile settings with the models that may decide for Kupo, as the service reports them (D115). */
export interface DecisionDocument { values: UserSettings; models: KupoDecisionModel[] }
export const decisionScope: SettingScope<DecisionDocument> = {
  live: false,
  read: async (context) => {
    const { values, revision } = liveSnapshot(context).settings;
    if (values.kupo.workflow !== "auto") throw new SettingProblem("Only automatic Kupo has a decision model. Set the Kupo engine to Automatic first.");
    return { document: { values, models: (await context.sdk.routing.decisionModels()).models }, revision };
  },
  save: (context, next, current) => settingsScope.save(context, next.values, { document: current.document.values, revision: current.revision }),
};

type Application = Awaited<ReturnType<AskContext["sdk"]["application"]["status"]>>["configuration"]["values"];
export const applicationScope: SettingScope<Application> = {
  live: false,
  read: async ({ sdk }) => { const { values, revision } = (await sdk.application.status()).configuration; return { document: values, revision }; },
  save: async ({ sdk }, next, current) => {
    const keys = (["menuBar", "keepServiceOnWindowClose", "automaticUpdates", "instructionsSource"] as const).filter((key) => !same(next[key], current.document[key]));
    await sdk.application.configure(Object.fromEntries(keys.map((key) => [key, next[key] ?? null])), current.revision);
    if (keys.some((key) => key === "menuBar" || key === "keepServiceOnWindowClose")) await window.moguri.applyApplicationPreferences();
  },
};
export interface DiskDocument { sizeGiB: number | null }
export const diskScope: SettingScope<DiskDocument> = {
  live: false,
  read: async ({ sdk }) => {
    const { supported, disk } = (await sdk.application.disk.status()).disk;
    if (!supported) throw new SettingProblem("This computer can't create the virtual disk. It needs macOS.");
    return { document: { sizeGiB: disk && disk.status !== "off" ? disk.sizeGiB : null }, revision: disk?.revision ?? 0 };
  },
  save: ({ sdk }, next, current) => sdk.application.disk.configure(next.sizeGiB, current.revision),
};
export const phoneScope: SettingScope<PhoneGatewaySettings> = {
  live: false,
  read: async ({ sdk }) => { const { settings, revision } = (await sdk.application.phone.status()).gateway; return { document: { ...settings, terminals: settings.terminals ?? false, notifications: settings.notifications ?? false }, revision }; },
  save: ({ sdk }, next, current) => sdk.application.phone.configure(Object.fromEntries((["enabled", "port", "allowedLogins", "terminals", "notifications"] as const)
    .filter((key) => !same(next[key], current.document[key])).map((key) => [key, next[key] ?? false])), current.revision),
};
export const telemetryScope: SettingScope<Required<OtlpInput>> = {
  live: true,
  read: (context) => {
    const { enabled, endpoint, samplingRatio, logs, headers, genai, encoding, revision } = liveSnapshot(context).telemetryExport;
    return { document: { enabled, endpoint, samplingRatio, logs: logs ?? false, headers: headers ?? [], genai: genai ?? false, encoding: encoding ?? "json" }, revision };
  },
  save: async ({ sdk }, next, current) => {
    const { review } = await sdk.telemetry.export.review(next);
    if (review.revision !== current.revision) throw new SettingProblem("The export settings changed while this was being saved.");
    await sdk.telemetry.export.apply(review);
  },
};
export interface ProfileDocument { name: string; color: string | null }
export const profileScope: SettingScope<ProfileDocument> = {
  live: false,
  read: async ({ sdk }) => {
    const profile = (await sdk.profiles.list()).catalog.profiles.find((entry) => entry.id === sdk.profileId);
    if (!profile) throw new SettingProblem("The active profile could not be read.");
    return { document: { name: profile.name, color: profile.color }, revision: profile.revision };
  },
  save: ({ sdk }, next, current) => sdk.profiles.update(sdk.profileId, { name: next.name, color: next.color }, current.revision),
};
export interface BudgetDocument { limit: BudgetLimit | null }
export const profileBudgetScope: SettingScope<BudgetDocument> = {
  live: true,
  read: (context) => { const { limit, revision } = liveSnapshot(context).budgetPolicy; return { document: { limit }, revision }; },
  save: ({ sdk }, next, current) => sdk.budgets.policy(next.limit, current.revision, true),
};
export const globalBudgetScope: SettingScope<BudgetDocument> = {
  live: false,
  read: async ({ sdk }) => { const { limit, revision } = (await sdk.profiles.list()).catalog.globalBudget; return { document: { limit }, revision }; },
  save: ({ sdk }, next, current) => sdk.profiles.globalBudget(next.limit, current.revision, true),
};
type Environment = Snapshot["policy"]["allowedEnvs"][number];
export interface PolicyDocument { allowedEnvs: Environment[] }
export const policyScope: SettingScope<PolicyDocument> = {
  live: true,
  read: (context) => { const { allowedEnvs, revision } = liveSnapshot(context).policy; return { document: { allowedEnvs: [...allowedEnvs] }, revision }; },
  // `policy.set` takes no revision, so compare the newest one here.
  save: async (context, next, current) => {
    if (liveSnapshot(context).policy.revision !== current.revision) throw new SettingProblem("The allowed environments changed while this was being saved.");
    await context.sdk.command({ type: "policy.set", allowedEnvs: next.allowedEnvs });
  },
};
/** Allowed websites by site and scope; the service gives each its id. */
export type AllowedSite = Pick<WebAllowance, "site" | "scope">;
export interface WebsiteDocument { sites: AllowedSite[] }
export const websiteScope: SettingScope<WebsiteDocument> = {
  live: true,
  read: (context) => { const { values, revision } = liveSnapshot(context).settings; return { document: { sites: (values.permissions.webAllowlist ?? []).map(({ site, scope }) => ({ site, scope })) }, revision }; },
  save: async (context, next, current) => {
    const missing = (from: AllowedSite[], other: AllowedSite[]) => from.filter((entry) => !other.some((candidate) => same(candidate, entry)));
    const added = missing(next.sites, current.document.sites), removed = missing(current.document.sites, next.sites);
    if (added.length + removed.length !== 1) throw new SettingProblem("Allow or remove one website at a time.");
    if (added[0]) { await context.sdk.webAllowlist.add(added[0].site, added[0].scope, current.revision); return; }
    const entry = liveSnapshot(context).settings.values.permissions.webAllowlist?.find(({ site, scope }) => same({ site, scope }, removed[0]));
    if (!entry) throw new SettingProblem("That website is no longer on the list.");
    await context.sdk.webAllowlist.remove(entry.id, current.revision);
  },
};
export interface SwitchDocument { on: boolean }
const folderOf = (context: AskContext): WorkspaceFolder => named(liveSnapshot(context).workspaceFolders, context.item, (folder) => [folder.id, folder.root.root], "workspace folder");
export const folderSyncScope: SettingScope<SwitchDocument> = {
  live: true,
  read: (context) => { const folder = folderOf(context); return { document: { on: folder.sync }, revision: folder.revision }; },
  save: (context, next, current) => context.sdk.projects.folders.configure(folderOf(context).id, next.on, current.revision),
};
export const guideScope: SettingScope<Pick<GuideState, "level" | "hints">> = {
  live: true,
  read: ({ sdk }) => { const { level, hints } = readGuide(sdk.profileId); return { document: { level: level ?? "ide", hints }, revision: 0 }; },
  save: async ({ sdk }, next) => saveGuide(sdk.profileId, next),
};
export const autoRemoveScope: SettingScope<SwitchDocument> = {
  live: true,
  read: ({ sdk }) => ({ document: { on: readAutoRemoveMissing(sdk.profileId) }, revision: 0 }),
  save: async ({ sdk }, next) => saveAutoRemoveMissing(sdk.profileId, next.on),
};
const catalogueOf = (context: AskContext) => {
  const { catalogue } = liveSnapshot(context).provider;
  if (!catalogue) throw new SettingProblem("The model list is not ready yet. Try again when Moguri has connected to a provider.");
  return catalogue;
};
const providerOf = (context: AskContext) => named(catalogueOf(context).providers, context.item, (provider) => [provider.id, provider.name], "model provider");
export const providerScope: SettingScope<SwitchDocument> = {
  live: true,
  read: (context) => ({ document: { on: providerOf(context).enabled }, revision: liveSnapshot(context).settings.revision }),
  save: (context, next, current) => context.sdk.models.setProviderEnabled(providerOf(context).id, next.on, current.revision),
};
export const modelOf = (context: AskContext): ModelCatalogueEntry => named(catalogueOf(context).models, context.item, (model) => [model.apiModelId, model.name], "model");
export interface ModelDocument { enabled: boolean; source: string | null }
export const modelScope: SettingScope<ModelDocument> = {
  live: true,
  read: (context) => { const model = modelOf(context); return { document: { enabled: model.enabled, source: model.sourceModelId }, revision: liveSnapshot(context).settings.revision }; },
  save: async (context, next, current) => {
    const id = modelOf(context).apiModelId, enabled = next.enabled !== current.document.enabled, source = next.source !== current.document.source;
    if (enabled && source) throw new SettingProblem("Change whether a model is on, or its source, not both at once.");
    if (enabled) await context.sdk.models.setEnabled(id, next.enabled, current.revision);
    else if (next.source === null) throw new SettingProblem("A model's source can be changed but not cleared.");
    else await context.sdk.models.selectSource(id, next.source, current.revision);
  },
};
const skillOf = async (context: AskContext) => {
  const { groups } = await context.sdk.skills.list();
  return named(groups.flatMap((group) => group.skills), context.item, (skill) => [skill.key, skill.name], "skill");
};
export const skillScope: SettingScope<SwitchDocument> = {
  live: false,
  read: async (context) => {
    const skill = await skillOf(context);
    if (skill.state !== "on" && skill.state !== "off") throw new SettingProblem(`${skill.name} has to be reviewed and trusted in Settings before it can be turned on.`);
    return { document: { on: skill.state === "on" }, revision: skill.registry?.revision ?? 0 };
  },
  save: async (context, next, current) => {
    const skill = await skillOf(context);
    if (skill.registry) await context.sdk.capabilities.toggle(skill.registry.capabilityId, next.on, current.revision);
    else if (skill.source) await context.sdk.skills.setEnabled(skill.source.sourceId, skill.source.path, next.on);
    else throw new SettingProblem(`${skill.name} can't be switched from here.`);
  },
};

export const projectScope: SettingScope<ProjectSettings> = {
  live: true,
  read: (context) => {
    const { id } = projectOf(context), { values, revision } = liveSnapshot(context).projectConfigurations.find((entry) => entry.projectId === id) ?? defaultProjectConfiguration(id);
    return { document: values, revision };
  },
  save: (context, next, current) => context.sdk.projects.configure(projectOf(context).id, valid(ProjectSettingsSchema, next), current.revision),
};
/** Script trust covers exact files, so an untrusted project is read with the review the user would approve. */
export interface TrustDocument { trusted: boolean; files: number; preview: RepositoryTrustPreview | null }
export const trustScope: SettingScope<TrustDocument> = {
  live: false,
  read: async (context) => {
    const { id } = projectOf(context), record = liveSnapshot(context).repositoryTrusts.find((trust) => trust.projectId === id), trusted = record?.status === "trusted";
    return { document: { trusted, files: record?.files ?? 0, preview: trusted ? null : (await context.sdk.repositoryTrust.preview(id)).preview }, revision: record?.revision ?? -1 };
  },
  save: (context, next, current) => {
    if (!next.trusted) return context.sdk.repositoryTrust.revoke(projectOf(context).id, current.revision);
    if (!current.document.preview) throw new SettingProblem("The scripts to trust could not be read. Review them in Settings.");
    return context.sdk.repositoryTrust.trust(current.document.preview);
  },
};
const registryConfig = ({ name, url, packages, advisoryUrl, sharePrivateMetadata }: DependencyRegistryPreview): DependencyRegistryConfig => ({ name, url, packages, advisoryUrl, sharePrivateMetadata });
const registryRevision = (registries: readonly DependencyRegistryPreview[]) => registries.reduce((sum, registry) => sum + registry.revision, registries.length);
/** Private registries, each saved by itself. The service gives them ids, so entries are matched by name. */
export const registryScope: SettingScope<DependencyRegistryConfig[]> = {
  live: false,
  read: async ({ sdk }) => { const { registries } = await sdk.cache.registries.list(); return { document: registries.map(registryConfig), revision: registryRevision(registries) }; },
  save: async ({ sdk }, next, current) => {
    const { registries } = await sdk.cache.registries.list();
    if (registryRevision(registries) !== current.revision || !same(registries.map(registryConfig), current.document)) throw new SettingProblem("The registries changed while this was being saved.");
    for (const registry of registries) if (!next.some((entry) => entry.name === registry.name)) await sdk.cache.registries.remove(registry.id, registry.revision);
    for (const entry of next) {
      const registry = registries.find((other) => other.name === entry.name);
      if (!registry || !same(registryConfig(registry), entry)) await sdk.cache.registries.save(entry, registry?.revision ?? 0, registry?.id);
    }
  },
};
export const isFolderChat = (context: AskContext): boolean => Boolean(projectOf(context).workspaceFolderId);
export type Board = BoardConfig & Required<Pick<BoardConfig, "kanban" | "githubSync">>;
export const boardScope: SettingScope<Board> = {
  live: true,
  read: (context) => {
    const { id } = projectOf(context), board = liveSnapshot(context).boards.find((entry) => entry.projectId === id) ?? defaultBoard(id);
    return { document: saved({ columns: board.columns, mergedColumnId: board.mergedColumnId, autoRefreshPrs: board.autoRefreshPrs, githubAccess: board.githubAccess, linear: board.linear,
      kanban: kanbanPreferences(board), githubSync: githubSyncSettings(board) }), revision: board.revision };
  },
  save: (context, next, current) => context.sdk.issues.configure(projectOf(context).id, valid(BoardConfigSchema, next), current.revision),
};
/** The issues on a project's board, to refuse removing a phase that still has some. */
export const phaseHasIssues = (context: AskContext, phaseId: string): boolean =>
  liveSnapshot(context).issues.some((issue) => issue.projectId === context.projectId && issue.phaseId === phaseId);
