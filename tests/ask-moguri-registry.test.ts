import assert from "node:assert/strict";
import test from "node:test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";
import { GUIDANCE_GROUPS, MoguriSdk, WORKFLOW_GUIDANCE_FIELDS, defaultSettings, type BoardConfig, type ProjectSettings, type Snapshot, type UserSettings } from "@moguri-dev/sdk";
import type { VirtualDiskOptions } from "@moguri-dev/sdk/testing";
import { ASK_MOGURI_SETTINGS } from "../apps/desktop/src/ask-moguri-registry.ts";
import { LINK_ONLY, LINK_ONLY_REASONS, SECRET_SETTINGS, linkOnlyReason, type LinkOnlyReason } from "../apps/desktop/src/ask-moguri-link-only.ts";
import { SETTINGS_GROUPS, type SettingsTab } from "../apps/desktop/src/settings-catalog.ts";
import { SettingProblem, planChange, same, undone, type AskContext, type AskSetting, type SettingOperation } from "../apps/desktop/src/ask-moguri-setting.ts";
import { diskScope, trustScope } from "../apps/desktop/src/ask-moguri-scopes.ts";
import { sectionLabel } from "../apps/desktop/src/settings-links.ts";
import { AGENT_HARNESSES, sectionSettings, settingSlug } from "../apps/desktop/src/settings-map.ts";
import { setupFixture } from "./fixture.ts";
import { virtualDisk } from "./fixtures/windows.ts";

const sections = SETTINGS_GROUPS.flatMap((group) => group.items.map((item) => item.id as SettingsTab));

test("every setting is changeable from a card, a secret, or on the link-only list with a reason", () => {
  for (const section of sections) for (const name of sectionSettings(section)) {
    const places = [ASK_MOGURI_SETTINGS.some((entry) => entry.section === section && entry.name === name), SECRET_SETTINGS.some((entry) => entry.section === section && entry.name === name),
      linkOnlyReason(section, name) !== null].filter(Boolean).length;
    assert.equal(places, 1, places ? `${section} / ${name} is on more than one list` :
      `${section} / ${name} is new: add it to ask-moguri-registry.ts, or to ask-moguri-link-only.ts with the reason it is not a saved setting`);
  }
});

test("no list names a setting that does not exist", () => {
  for (const entry of ASK_MOGURI_SETTINGS) assert.ok(sectionSettings(entry.section).includes(entry.link ?? entry.name), `${entry.section} / ${entry.name}`);
  for (const entry of SECRET_SETTINGS) assert.ok(sectionSettings(entry.section).includes(entry.open?.(undefined) ?? entry.name), `${entry.section} / ${entry.name}`);
  for (const [section, reasons] of Object.entries(LINK_ONLY)) for (const name of Object.values(reasons).flat()) assert.ok(sectionSettings(section as SettingsTab).includes(name), `${section} / ${name}`);
  const addresses = ASK_MOGURI_SETTINGS.map((entry) => `${entry.section}/${settingSlug(entry.name)}`);
  assert.deepEqual(addresses.filter((address, index) => addresses.indexOf(address) !== index), []);
});

/** One generated proposal per setting: what makes it apply, the operation, and the project or row it names. */
interface Sample { operation?: SettingOperation | ((world: World) => SettingOperation); prepare?: (world: World) => Promise<unknown>; item?: string | ((world: World) => string) }
interface World { sdk: MoguriSdk; projectId: string; modelId: string; directory: string; folder: string }
const set = (to: unknown): SettingOperation => ({ type: "set", to }), add = (entry: unknown): SettingOperation => ({ type: "add", entry });
const snapshotOf = (sdk: MoguriSdk) => sdk.getState().snapshot!;
const save = async (sdk: MoguriSdk, change: (values: UserSettings) => UserSettings) => { const { values, revision } = snapshotOf(sdk).settings; await sdk.settings.update(change(structuredClone(values)), revision, false); };
const saveProject = async ({ sdk, projectId }: World, change: (values: ProjectSettings) => ProjectSettings) => {
  const { configuration } = await sdk.projects.configuration(projectId);
  await sdk.projects.configure(projectId, change(structuredClone(configuration.values)), configuration.revision);
};
/** Applies one other registry entry first, such as the engine a Kupo setting belongs to. */
const first = (section: SettingsTab, name: string, operation: SettingOperation, project = false) => async (world: World) => {
  const setting = ASK_MOGURI_SETTINGS.find((entry) => entry.section === section && entry.name === name)!, context = { sdk: world.sdk, snapshot: snapshotOf(world.sdk), ...(project ? { projectId: world.projectId } : {}) };
  const loaded = await setting.scope.read(context), plan = planChange(setting, loaded, context, operation);
  if (!plan.unchanged) await setting.scope.save(context, plan.next, loaded);
};
const kupoModel = first("startup", "Global default model", set("kupo")), kupoProfileModel = first("startup", "Default model", set("kupo"));
const single = first("kupo", "kupo workflow", set("single"));
const compound = ({ sdk, modelId }: World) => save(sdk, (values) => ({ ...values, kupo: { workflow: "compound", enabled: false, classifierModelId: null, approvedModelIds: [modelId, "sample/other"], allowHosted: false, minimumConfidence: 0.7,
  routes: [{ id: "sample", pattern: "cascade", draftId: modelId, escalationId: "sample/other" }], lineageReviews: [], limits: { routerTokens: 512, proposalTokens: 2048, criticTokens: 1024, timeoutMs: 300_000 } } }));
const collector = first("general", "OTLP collector origin", set("http://127.0.0.1:4318"));
const login = first("phone", "Allowed Tailscale logins", add("sample@example.com"));
const server = { name: "Sample tools", enabled: false, transport: { type: "stdio", command: "/usr/bin/true", args: [] } };
const endpoint = { name: "Sample server", enabled: false, baseUrl: "http://127.0.0.1:18080/v1", auth: "none", models: [{ id: "sample", name: "Sample", contextWindow: 32_768, maxTokens: 4096, imageInput: false }] };
const projectScript = (world: World) => saveProject(world, (values) => ({ ...values, scripts: [{ id: "sample", name: "Sample script", command: "true" }] }));
const source = first("instructions", "Instructions repository", set("https://git.example.com/sample/instructions.git"));
const ownModel = (name: string) => (world: World) => first("startup", name, set(world.modelId))(world);
/** A generated mono 16 kHz PCM16 WAV of a tenth of a second. */
const chime = async ({ sdk }: World) => {
  const samples = 1600, bytes = Buffer.alloc(44 + samples * 2);
  bytes.write("RIFF", 0); bytes.writeUInt32LE(36 + samples * 2, 4); bytes.write("WAVEfmt ", 8); bytes.writeUInt32LE(16, 16); bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(16_000, 24); bytes.writeUInt32LE(32_000, 28); bytes.writeUInt16LE(2, 32); bytes.writeUInt16LE(16, 34); bytes.write("data", 36); bytes.writeUInt32LE(samples * 2, 40);
  await sdk.notifications.importSound("Sample chime", bytes);
};
const text = (value: string): Sample => ({ operation: set(value) });

/** The disk is created, resized and removed in the background; its revision moves until that is done. */
const diskSettled = async (sdk: MoguriSdk) => { for (let attempt = 0; attempt < 200; attempt++) { const { disk } = (await sdk.application.disk.status()).disk; if (!disk || disk.status === "ready" || disk.status === "off") return; await new Promise((resolve) => setTimeout(resolve, 25)); } throw new Error("The generated disk did not settle."); };

const SAMPLES: Record<string, Sample> = {
  "general/Your name": text("Sample Person"), "general/OTLP collector origin": text("https://collector.example.com/otlp"), "general/OTLP credential header names": { prepare: collector, operation: add("x-api-key") },
  "general/Enable metadata-only OTLP export": { prepare: collector }, "general/Profile name": text("Sample profile"), "general/Profile accent": text("#557799"), "general/OTLP trace sampling ratio": { operation: set(0.25) },
  "repositories/Keep in sync": { prepare: async ({ sdk, folder }) => { const { preview } = await sdk.projects.folders.preview(folder); await sdk.projects.folders.import(preview, [], true, true); }, item: ({ sdk }) => snapshotOf(sdk).workspaceFolders[0]!.root.root },
  "project/Installer command": text("npm run package"), "project/Read-only folders": { operation: add("docs") }, "project/Denied folders": { operation: add("private") }, "project/Remote workspace path": text("/srv/sample"),
  "project/Play button script": { prepare: projectScript, operation: set("Sample script") }, "project/Cleanup script": { prepare: projectScript, operation: set("sample") }, "project/Project instruction override": text("Sample line one.\nSample line two."),
  "project/Porto project": text("sample"), "project/Porto executable": text("sample-porto"), "project/Main branch": text("trunk"), "project/Branch name pattern": text("sample/{slug}-{id}"), "project/Instructions file": text("docs/AGENTS.md"),
  "project/MCP file": text("tools/mcp.json"), "project/Plan file": text("docs/sample-plan.md"), "project/Repository tour prompt": { prepare: first("project", "Override the tour prompt for this repository", set(true), true), operation: set("Sample tour prompt") },
  ...Object.fromEntries(WORKFLOW_GUIDANCE_FIELDS.map(({ label }) => [`project/Project ${label}`, { prepare: first("project", `Override ${label}`, set(true), true), operation: set("Sample guidance") }])),
  "project/Project startup control overrides": { operation: set({ verbosity: "minimal" }) }, "project/Project SendBox configuration (null inherits global)": { operation: set(structuredClone(defaultSettings().sandbox)) },
  "project/Project scripts": { operation: add({ name: "Sample script", command: "true" }) }, "project/Reviewed project MCP servers": { operation: add(server) },
  "project/Eligible Kanban phases": { operation: { type: "remove", key: "backlog" } }, "project/Ticket workflow": { operation: { type: "edit", key: "Backlog", to: { name: "Sample phase" } } }, "project/Linear team UUID": text("SAMPLE-team-1"),
  "project/Enable read-only Linear import for this project": { prepare: first("project", "Linear team UUID", set("SAMPLE-team-1"), true) },
  ...Object.fromEntries(AGENT_HARNESSES.map(({ executable }) => [`providers/${executable}`, text("/opt/sample/bin/agent")])),
  "providers/Availability": { item: ({ sdk }) => snapshotOf(sdk).provider.catalogue!.providers[0]!.id }, "providers/Enabled models and sources": { item: ({ sdk }) => snapshotOf(sdk).provider.catalogue!.models[0]!.apiModelId },
  "project/Repository script trust": { prepare: async ({ sdk, projectId }) => {
    const folder = snapshotOf(sdk).projects.find((entry) => entry.id === projectId)!.path, git = (...args: string[]) => promisify(execFile)("git", ["-c", "user.name=Generated", "-c", "user.email=generated@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: folder });
    await writeFile(join(folder, "check.sh"), "#!/bin/sh\nexit 0\n"); await git("init", "-q"); await git("add", "check.sh"); await git("commit", "-qm", "Generated");
  }, operation: set(true) },
  "cache/Registry": { operation: add({ name: "Sample registry", url: "https://packages.example.com/npm/", packages: ["@sample/*"], advisoryUrl: "https://advisories.example.com/v1/querybatch", sharePrivateMetadata: false }) },
  "providers/Model source": { item: ({ sdk }) => snapshotOf(sdk).provider.catalogue!.models[0]!.apiModelId, operation: set("sample/other-source") },
  "localModels/Local model endpoints": { operation: add(endpoint) },
  "kupo/Enable kupo Single": { prepare: single }, "kupo/kupo classifier": { prepare: single }, "kupo/Approved solvers": { prepare: single, operation: (world) => add(world.modelId) },
  "kupo/Models": { prepare: ({ sdk, modelId }) => save(sdk, (values) => ({ ...values, kupo: { ...values.kupo, approvedModelIds: [modelId, "sample/other"] } })), operation: { type: "remove", key: "sample/other" } },
  "kupo/Classifier confidence threshold": { operation: set(0.8) }, "kupo/Advanced automatic routing policy": { operation: set({ minimumConfidence: 0.9 }) }, "kupo/Complete compound routing policy": { prepare: compound, operation: set({ minimumConfidence: 0.9 }) },
  "decisions/Decision provider policy": { operation: set({ enabled: false, timeoutMs: 9000 }) },
  "github/Branch name prefix": text("sample/"), "github/PR tour prompt": text("Sample tour prompt"),
  "mcpServers/Configured MCP servers": { operation: add(server) }, "mcpServers/Tool preference order": { operation: set(["cli", "rest", "mcp-direct", "mcp-gateway"]) }, "sql/SQL daemon endpoint": text("http://127.0.0.1:19147"),
  "stainless/Stainless app location": text("/Applications/Sample.app"), "phone/Let paired phones reach Moguri": { prepare: login }, "phone/Allowed Tailscale logins": { operation: add("sample@example.com") }, "phone/Phone gateway port": { operation: set(18_123) },
  "permissions/Local website allowlist": { operation: add({ site: "docs.example.com", scope: { kind: "global" } }) }, "permissions/Tool and exact-command permissions": { operation: add({ command: "npm test", decision: "deny" }), item: "commands" },
  "sendbox/SendBox configuration": { operation: set({ configPath: "/tmp/sample-sandbox.yaml" }) }, "remote/SSH target (null disables)": { operation: set({ id: "sample", name: "Sample host", host: "sample.example.com", port: 22, user: "sample", hostKey: "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIFNhbXBsZQ", identityFile: "/tmp/sample_id",
    stateDir: "/srv/sample", command: ["moguri"], allowCopilot: false, models: [] }) },
  "project/Merged PR destination": text("Review"), "retention/Virtual disk size": { prepare: async (world) => { await first("retention", "Limit session worktrees to a virtual disk", set(true))(world); await diskSettled(world.sdk); } },
  "startup/Global default thinking effort": { prepare: ownModel("Global default model"), operation: set("high") }, "startup/Default thinking effort": { prepare: ownModel("Default model"), operation: set("high") },
  "notifications/Needs attention sound": { prepare: chime, operation: set("Sample chime") }, "notifications/Session completed sound": { prepare: chime, operation: set("Sample chime") },
  "voice/Voice input device": { prepare: ({ sdk }) => save(sdk, (values) => ({ ...values, voice: { ...values.voice, inputDeviceId: "sample-microphone" } })), operation: set("default") },
  "skills/All skills": { item: "sample-skill", prepare: async ({ sdk, folder }) => {
    await mkdir(join(folder, "sample-skill")); await writeFile(join(folder, "sample-skill", "SKILL.md"), "---\nname: sample-skill\ndescription: A generated sample skill.\n---\n\nSample text.\n");
    await first("skills", "Skill gateway", add({ name: "Sample skills", enabled: true, kind: "local", path: folder }))({ sdk } as World);
  } },
  "startup/Global default Kupo mode": { prepare: kupoModel }, "startup/Default Kupo mode": { prepare: kupoProfileModel },
  "startup/Global and current-profile startup defaults": { operation: set({ profile: { verbosity: "detailed" } }) },
  "worktrees/Worktrees folder": text("/tmp/sample-worktrees"), "budgets/Budget wind-down policy": { operation: set({ outputTokens: 300 }) },
  "budgets/Budget model estimates": { operation: add({ modelId: "sample/model", inputUsdPerMillion: 1, outputUsdPerMillion: 2, effectiveAt: "2026-01-02", source: "user-estimate" }), item: "rates" },
  "budgets/Current-profile hard policy": { operation: set({ basis: "estimate", tokens: 1_000_000 }) }, "budgets/Global hard policy": { operation: set({ basis: "estimate", usd: 20 }) },
  "instructions/Global user guidance": text("Sample guidance"), ...Object.fromEntries(GUIDANCE_GROUPS.flatMap((group) => group.fields.map(({ label }) => [`instructions/${label}`, text("Sample guidance")]))),
  "instructions/Instructions repository": text("https://git.example.com/sample/instructions.git"), "instructions/Instructions branch or tag": { prepare: source, operation: set("stable") }, "instructions/Instructions file": { prepare: source, operation: set("agents/AGENTS.md") },
  "systemPrompt/Editable system prompt": text("Sample system prompt."), "skills/Skill gateway": { operation: add({ name: "Sample skills", enabled: false, kind: "local", path: "/tmp/sample-skills" }) },
  "appearance/Customize color mode": { operation: set({ dark: { accent: "#8fe0bd" } }) },
  "accessibility/Commands shortcut": text("Primary+Shift+KeyP"), "accessibility/Terminal copy shortcut": text("Primary+Shift+KeyX"), "accessibility/Open Moguri shortcut": text("none"), "accessibility/Voice shortcut": text("Alt+Space"),
  "voice/Dictation language": text("en-US"),
};

/** Toggles, choices and numbers need no sample: this proposes another value than the saved one. */
function generated(setting: AskSetting, state: { document: unknown; context: AskContext }): SettingOperation {
  const current = setting.read(state);
  if (setting.kind === "toggle") return set(!current);
  const range = /from ([\d.]+) to/.exec(setting.accepts);
  if (setting.kind === "number" && range) return set([Number(range[1]) + 1, Number(range[1]) + 2].find((value) => value !== current));
  if (setting.kind === "choice") {
    const listed = [...setting.accepts.matchAll(/`([^`]+)`/g)].map((match) => match[1]!), candidate = [...listed, state.context.snapshot.provider.models.find((model) => !model.synthetic)?.id, "backlog", "review"].find((value) => {
      try { return value !== undefined && value !== current && setting.check(value, state) !== current; } catch { return false; }
    });
    if (candidate !== undefined) return set(candidate);
  }
  throw new Error(`Give ${setting.section} / ${setting.name} a sample in tests/ask-moguri-registry.test.ts.`);
}

/** Proposals each kind of setting must refuse, in words the card can show. */
function refused(setting: AskSetting): SettingOperation[] {
  const limit = Number(/(?:up to|to) ([\d.]+)(?: characters| \w+)?(?:, or .*)?$/.exec(setting.accepts)?.[1]);
  if (setting.kind === "toggle") return [set("maybe"), set(1), set(null), add(true)];
  if (setting.kind === "choice") return [set("no such choice"), set({}), set(null)];
  if (setting.kind === "number") return [set(limit + 1), set("many"), set(Number.NaN), set(true), { type: "remove", key: "1" }];
  if (setting.kind === "text") return [set({}), set("Sample\u202etext"), ...(limit ? [set("x".repeat(limit + 1))] : []), add("Sample")];
  return [set(3), set("Sample\u200b"), { type: "remove", key: "no such entry" }, { type: "edit", key: "no such entry", to: {} }];
}

/** Runs one registry entry against a real service: reads it, applies a generated change, reads the saved value and undoes it. */
async function roundTrip(world: World, setting: AskSetting, sample: Sample) {
  const { sdk } = world;
  await sample.prepare?.(world);
  const context = (): AskContext => ({ sdk, snapshot: snapshotOf(sdk), ...(setting.project ? { projectId: world.projectId } : {}),
    ...(sample.item ? { item: typeof sample.item === "string" ? sample.item : sample.item(world) } : {}) });
  const loaded = structuredClone(await setting.scope.read(context())), operation = (typeof sample.operation === "function" ? sample.operation(world) : sample.operation) ?? generated(setting, { document: loaded.document, context: context() });
  for (const invalid of refused(setting)) assert.throws(() => planChange(setting, loaded, context(), invalid), (error) => error instanceof SettingProblem && error.message.length > 10, JSON.stringify(invalid));
  const plan = planChange(setting, loaded, context(), operation);
  assert.equal(plan.unchanged, false, "the sample proposes another value than the saved one");
  assert.equal(setting.show(plan.after, { document: plan.next, context: context() }).trim().length > 0, true, "the new value has words");
  await setting.scope.save(context(), plan.next, loaded);
  if (setting.scope === diskScope) await diskSettled(sdk);
  const applied = await setting.scope.read(context());
  assert.deepEqual(setting.read({ document: applied.document, context: context() }), plan.after, "the saved value is the one the card showed");
  if (loaded.revision !== applied.revision) await assert.rejects(async () => setting.scope.save(context(), loaded.document, loaded), "a save with an old revision is refused");
  const restored = undone(applied.document, loaded.document, plan.next);
  await setting.scope.save(context(), restored, await setting.scope.read(context()));
  if (setting.scope === diskScope) await diskSettled(sdk);
  const final = await setting.scope.read(context());
  if (setting.scope === trustScope) { assert.match(setting.show(true, { document: loaded.document, context: context() }), /check\.sh  sha256=[a-f0-9]{64}/); assert.equal(setting.read({ document: final.document, context: context() }), false); return; }
  assert.ok(same(final.document, loaded.document), `undo puts everything back: ${JSON.stringify(final.document).slice(0, 400)}`);
}

/**
 * Settings whose save needs the outside world (a GitHub account, a second model provider) or that a generated service refuses
 * (`~/.moguri` belongs to the installed app, a speech model needs its own review). A small stand-in keeps their document and refuses an old revision like the service does.
 */
function standIn(sdk: MoguriSdk): MoguriSdk {
  let snapshot = structuredClone(snapshotOf(sdk)), application = { revision: 3, values: { menuBar: true, automaticUpdates: true, keepServiceOnWindowClose: true } as Record<string, unknown> };
  const revised = (expected: number, actual: number) => { if (expected !== actual) throw new Error("The revision changed."); return actual + 1; };
  const model = snapshot.provider.catalogue!.models[0]!, offering = model.offerings[0]!;
  model.offerings = [offering, { ...offering, model: { ...offering.model, id: "sample/other-source", name: "Other source" } }];
  snapshot.settings.values.voice.model = { source: "external", path: "/tmp/sample.gguf", sha256: "a".repeat(64), bytes: 1, runtime: "transcribe", architecture: "sample", name: "Sample", trustedAt: "2026-01-02T00:00:00.000Z" };
  return { profileId: sdk.profileId, settings: { update: async (values: UserSettings, revision: number) => { snapshot = { ...snapshot, settings: { ...snapshot.settings, values, revision: revised(revision, snapshot.settings.revision) } }; } }, getState: () => ({ snapshot }),
    application: { status: async () => ({ configuration: structuredClone(application) }), configure: async (changes: Record<string, unknown>, revision: number) => { application = { revision: revised(revision, application.revision), values: Object.fromEntries(Object.entries({ ...application.values, ...changes }).filter(([, value]) => value !== null)) }; } },
    issues: { configure: async (projectId: string, config: BoardConfig, revision: number) => { snapshot = { ...snapshot, boards: [{ ...config, projectId, revision: revised(revision, snapshot.boards.find((board) => board.projectId === projectId)?.revision ?? 0) }] }; } },
    models: { selectSource: async (id: string, source: string, revision: number) => { snapshot = structuredClone(snapshot); snapshot.settings.revision = revised(revision, snapshot.settings.revision); snapshot.provider.catalogue!.models.find((entry) => entry.apiModelId === id)!.sourceModelId = source; } },
  } as unknown as MoguriSdk;
}
const STAND_IN = new Set(["voice/Enable voice dictation", "project/Import open issues and keep linked cards updated", "providers/Model source", "instructions/Instructions repository", "instructions/Instructions branch or tag", "instructions/Instructions file"]);

const NEEDS_VIRTUAL_DISK = new Set(["retention/Limit session worktrees to a virtual disk", "retention/Virtual disk size"]);
const driver: NonNullable<VirtualDiskOptions["driver"]> = { supported: true, create: async () => {}, attach: async () => {}, detach: async () => {}, resize: async () => {}, compact: async () => {},
  mounted: () => true, space: () => ({ freeBytes: 50 * 1024 ** 3, totalBytes: 50 * 1024 ** 3 }) };
test("every setting reads, checks, saves and undoes against a real service", async (suite) => {
  const storage = new Map<string, string>(), previous = { window: globalThis.window, localStorage: globalThis.localStorage };
  Object.assign(globalThis, { localStorage: { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => { storage.set(key, value); } },
    window: Object.assign(new EventTarget(), { moguri: { homeDirectory: "/tmp/sample-home", applyApplicationPreferences: async () => {} } }) });
  try {
    for (const setting of ASK_MOGURI_SETTINGS) {
      const key = `${setting.section}/${setting.name}`;
      await suite.test(key, NEEDS_VIRTUAL_DISK.has(key) ? virtualDisk : {}, async () => {
        const fixture = await setupFixture({ reasoning: true, virtualDisk: { driver, intervalMs: 100 } }), sdk = await new MoguriSdk(fixture.service.connection).ready();
        try {
          const folder = join(fixture.directory, "sample-folder"); await mkdir(folder);
          await roundTrip({ sdk: STAND_IN.has(key) ? standIn(sdk) : sdk, projectId: fixture.session().projectId, modelId: fixture.modelId, directory: fixture.directory, folder }, setting, SAMPLES[key] ?? {});
        } finally { await sdk.disconnect(); await fixture.close(); }
      });
    }
  } finally { Object.assign(globalThis, previous); }
});

test("the docs list every setting that asks twice, every secret and every link-only entry with its reason", async () => {
  const page = await readFile("docs/settings/ask-moguri.md", "utf8"), missing = (lines: string[]) => lines.filter((line) => !page.includes(line));
  const row = (section: SettingsTab, names: readonly string[]) => names.length ? [`| ${sectionLabel(section)} | ${names.join("; ")} |`] : [];
  const twice = sections.flatMap((section) => row(section, ASK_MOGURI_SETTINGS.filter((entry) => entry.section === section && entry.protect).map((entry) => entry.name)));
  const secrets = sections.flatMap((section) => row(section, SECRET_SETTINGS.filter((entry) => entry.section === section).map((entry) => entry.name)));
  const linked = (Object.keys(LINK_ONLY_REASONS) as LinkOnlyReason[]).flatMap((reason) => [LINK_ONLY_REASONS[reason], ...sections.flatMap((section) => row(section, LINK_ONLY[section]?.[reason] ?? []))]);
  assert.equal(missing([...twice, ...secrets, ...linked]).join("\n"), "", "add or correct these lines in docs/settings/ask-moguri.md");
  assert.equal(page.split("\n").filter((line) => /^\| (?!Section|---)/.test(line)).length, twice.length + secrets.length + linked.length - Object.keys(LINK_ONLY_REASONS).length, "the page has no row for an entry that is gone");
});

const settingNamed = (section: SettingsTab, name: string) => ASK_MOGURI_SETTINGS.find((entry) => entry.section === section && entry.name === name)!;
test("a change that weakens protection or costs money is warned about, and the safe direction is not", async () => {
  const fixture = await setupFixture(), sdk = await new MoguriSdk(fixture.service.connection).ready();
  try {
    const context: AskContext = { sdk, snapshot: snapshotOf(sdk), projectId: fixture.session().projectId }, warning = async (section: SettingsTab, name: string, operation: SettingOperation, item?: string) => {
      const setting = settingNamed(section, name), loaded = await setting.scope.read(context);
      return planChange(setting, loaded, { ...context, ...(item ? { item } : {}) }, operation).warning;
    };
    const permit = (decision: string) => add({ command: "npm test", decision });
    for (const [section, name, operation, item] of [["permissions", "Default autonomy", set("Autopilot")], ["permissions", "Default autonomy", set("Autopilot Max")], ["permissions", "Tool and exact-command permissions", permit("allow"), "commands"],
      ["permissions", "Local website allowlist", add({ site: "docs.example.com", scope: { kind: "global" } })], ["phone", "Let paired phones use session terminals", set(true)], ["github", "Fix broken CI", set(true)],
      ["retention", "Confirm before deleting a session", set(false)], ["scripts", "Let the agent approve scripts with download or decode findings", set(true)], ["general", "OTLP collector origin", set("https://collector.example.com")],
      ["project", "Project scripts", add({ name: "test", command: "npm test" })], ["mcpServers", "Configured MCP servers", add(server)],
      ["instructions", "Global user guidance", set("Prefer small changes.")], ["instructions", "When fixing CI", set("Read the log first.")], ["project", "Project instruction override", set("Use tabs.")]] as [SettingsTab, string, SettingOperation, string?][])
      assert.ok(((await warning(section, name, operation, item)) ?? "").length > 30, `${section} / ${name} explains what it allows`);
    for (const [section, name, operation] of [["permissions", "Default autonomy", set("Manual")], ["kupo", "Allow hosted or network routing data", set(false)], ["appearance", "Theme", set("light")], ["permissions", "Default tool permission", set("deny")], ["instructions", "Global user guidance", set("")]] as [SettingsTab, string, SettingOperation][])
      assert.equal(await warning(section, name, operation), null, `${section} / ${name}`);
    // The same setting asks in the direction that takes a guard away, and not in the other.
    const denied = settingNamed("project", "Denied folders");
    const base = await denied.scope.read(context), blocked = planChange(denied, base, context, add("private"));
    assert.equal(blocked.warning, null);
    assert.ok(planChange(denied, { ...base, document: blocked.next }, context, { type: "remove", key: "private" }).warning);
  } finally { await sdk.disconnect(); await fixture.close(); }
});

test("Undo puts back only what the card changed, and refuses when that changed again", () => {
  const previous = { theme: "dark", sounds: { focused: true }, list: ["a"] }, next = { theme: "light", sounds: { focused: true }, list: ["a"] };
  assert.deepEqual(undone({ theme: "light", sounds: { focused: false }, list: ["a", "b"] }, previous, next), { theme: "dark", sounds: { focused: false }, list: ["a", "b"] });
  assert.throws(() => undone({ ...next, theme: "system" }, previous, next), (error) => error instanceof SettingProblem && /changed again/.test(error.message));
});

test("the decision model saves null for Automatic, warns about a slow local model and refuses one that can't decide", async () => {
  const setting = settingNamed("kupo", "Kupo decision model");
  const models = [{ modelId: "sample/fast", name: "Fast", location: "hosted", environments: ["Local"], reason: null, warning: null }, { modelId: "sample/slow", name: "Slow", location: "local", environments: ["Local"], reason: null, warning: { message: "Sample: this model is slow." } },
    { modelId: "sample/off", name: "Off", location: "local", environments: [], reason: "Sample: it is turned off." }];
  const saves: UserSettings[] = [], values = defaultSettings();
  let snapshot = { settings: { values, revision: 1 }, provider: { models: [] } } as unknown as Snapshot;
  const sdk = { getState: () => ({ snapshot }), routing: { decisionModels: async () => ({ models }) }, settings: { update: async (next: UserSettings) => { saves.push(next); snapshot = { ...snapshot, settings: { ...snapshot.settings, values: next, revision: snapshot.settings.revision + 1 } }; } } } as unknown as MoguriSdk;
  const apply = async (to: string) => {
    const context = { sdk, snapshot }, loaded = await setting.scope.read(context), plan = planChange(setting, loaded, context, set(to));
    await setting.scope.save(context, plan.next, loaded);
    const kupo = saves.at(-1)!.kupo; return { notice: plan.notice, saved: kupo.workflow === "auto" ? kupo.decisionModelId : undefined };
  };
  assert.deepEqual(await apply("sample/slow"), { notice: "Sample: this model is slow.", saved: "sample/slow" });
  assert.deepEqual(await apply("sample/fast"), { notice: null, saved: "sample/fast" });
  assert.deepEqual(await apply("automatic"), { notice: null, saved: null });
  await assert.rejects(apply("sample/off"), /can't be chosen now\. Sample: it is turned off\./);
});
