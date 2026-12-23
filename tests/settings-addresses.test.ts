import assert from "node:assert/strict";
import test from "node:test";
import { LINK_ONLY, SECRET_SETTINGS } from "../apps/desktop/src/ask-moguri-link-only.ts";
import { askMoguriSettingsMap } from "../apps/desktop/src/ask-moguri-proposals.ts";
import { ASK_MOGURI_SETTINGS } from "../apps/desktop/src/ask-moguri-registry.ts";
import { EXPERIMENTS, type Experiment } from "../apps/desktop/src/experiments.ts";
import { SETTINGS_GROUPS, searchSettings, type SettingsTab } from "../apps/desktop/src/settings-catalog.ts";
import { parseSettingsLink, settingName, settingsAddress, settingsLinkTitle } from "../apps/desktop/src/settings-links.ts";
import { SECTION_SETTINGS, sectionSettings, settingSlug } from "../apps/desktop/src/settings-map.ts";
import { scanSettingsSource } from "./fixtures/settings-source-scan.ts";

const sections = SETTINGS_GROUPS.flatMap((group) => group.items.map((item) => item.id as SettingsTab));

test("every setting the Settings source names has an address, and every address names a setting in the source", () => {
  const scanned = scanSettingsSource();
  assert.deepEqual(Object.keys(SECTION_SETTINGS).sort(), [...sections].sort(), "each Settings section has one entry in SECTION_SETTINGS");
  assert.deepEqual([...scanned.keys()].sort(), [...sections].sort(), "each Settings section is rendered by SettingsPanel");
  for (const section of sections.filter((id) => id !== "experimental")) {
    const source = scanned.get(section)!, listed = SECTION_SETTINGS[section];
    assert.deepEqual(source.filter((name) => !listed.includes(name)), [], `${section}: add these settings to SECTION_SETTINGS in settings-map.ts so they get an address`);
    assert.deepEqual(listed.filter((name) => !source.includes(name)), [], `${section}: these addresses no longer name a setting; remove or rename them in settings-map.ts`);
  }
  assert.deepEqual(SECTION_SETTINGS.experimental, (EXPERIMENTS as readonly Experiment[]).map((experiment) => experiment.title));
});

test("an address is the section id and a lowercase hyphenated name, unique inside its section", () => {
  assert.equal(settingSlug("Color palette"), "color-palette");
  assert.equal(settingSlug("  Estimate costs from each model's provider API prices. "), "estimate-costs-from-each-models-provider-api-prices");
  assert.equal(settingSlug("Registry URL (HTTPS)"), "registry-url-https");
  assert.equal(settingsAddress("appearance"), "#settings/appearance");
  assert.equal(settingsAddress("appearance", "Color palette"), "#settings/appearance/color-palette");
  for (const section of sections) {
    const slugs = sectionSettings(section).map(settingSlug);
    assert.ok(slugs.every((slug) => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)), section);
    assert.deepEqual(slugs.filter((slug, index) => slugs.indexOf(slug) !== index), [], `${section} has two settings with one address`);
    for (const name of sectionSettings(section)) {
      assert.deepEqual(parseSettingsLink(settingsAddress(section, name)), { section, setting: settingSlug(name) });
      assert.equal(settingName(section, settingSlug(name)), name);
    }
  }
});

test("a settings link resolves leniently and never to anything but a Settings section", () => {
  assert.deepEqual(parseSettingsLink("#settings/appearance/theme"), { section: "appearance", setting: "theme" });
  assert.deepEqual(parseSettingsLink("#settings/mcpservers"), { section: "mcpServers", setting: null });
  assert.deepEqual(parseSettingsLink("#settings/MCP%20gateway/Add%20a%20server"), { section: "mcpServers", setting: "add-a-server" });
  assert.deepEqual(parseSettingsLink("#settings/experimental"), { section: "experimental", setting: null });
  assert.deepEqual(parseSettingsLink("#settings/Experimental"), { section: "experimental", setting: null });
  assert.deepEqual(parseSettingsLink("#settings"), { section: "general", setting: null });
  assert.deepEqual(parseSettingsLink("#settings/"), { section: "general", setting: null });
  // A stale setting keeps its section; a stale section falls back to General and is reported.
  assert.deepEqual(parseSettingsLink("#settings/appearance/removed-setting"), { section: "appearance", setting: "removed-setting" });
  assert.deepEqual(parseSettingsLink("#settings/no-such-section/theme"), { section: "general", setting: "theme", unknownSection: "no-such-section" });
  assert.deepEqual(parseSettingsLink("#settings/<img src=x onerror=1>/%E0%A4%A"), { section: "general", setting: "e0-a4-a", unknownSection: "img srcx onerror1" });
  for (const other of [null, undefined, "", "#", "#setting/appearance", "#settingsx/appearance", "settings/appearance", "https://example.com/#settings/appearance",
    "moguri://app/#settings/appearance", "#user-content-settings", "javascript:alert(1)"]) assert.equal(parseSettingsLink(other), null, String(other));
  assert.equal(settingsLinkTitle({ section: "appearance", setting: "color-palette" }), "Interface / Appearance / Color palette");
  assert.equal(settingsLinkTitle({ section: "general", setting: null }), "General");
  assert.equal(settingsLinkTitle({ section: "appearance", setting: "removed-setting" }), "Interface / Appearance / removed setting");
});

test("the map Ask Moguri reads lists every section and setting, and what the registry lets it propose", () => {
  const map = askMoguriSettingsMap(), part = (title: string) => map.slice(map.indexOf(`\n## ${title}\n`)).slice(4).split("\n## ")[0]!;
  for (const section of sections) {
    assert.ok(map.includes(`\`${settingsAddress(section)}\``), section);
    for (const name of sectionSettings(section)) assert.ok(map.includes(`- ${name}: \`${settingsAddress(section, name)}\``), `${section} / ${name}`);
  }
  const lines = (title: string) => part(title).split("\n").filter((line) => line.startsWith("- "));
  const proposable = lines("Settings you may propose to change");
  assert.equal(proposable.length, ASK_MOGURI_SETTINGS.length);
  ASK_MOGURI_SETTINGS.forEach((entry, index) => {
    const line = proposable[index]!;
    assert.ok(line.startsWith(`- \`${entry.section}/${settingSlug(entry.name)}\` (${entry.name}): `), line);
    assert.equal(line.endsWith(" Asks twice."), entry.protect !== undefined, line);
    assert.equal(line.includes(" Needs `project`."), entry.project === true, line);
  });
  assert.equal(lines("Secrets").length, SECRET_SETTINGS.length);
  const explained = part("Link-only entries");
  for (const [section, reasons] of Object.entries(LINK_ONLY)) for (const name of Object.values(reasons).flat()) assert.ok(explained.includes(`\`${section}/${settingSlug(name)}\``), `${section} / ${name}`);
  assert.doesNotMatch(map, /\u2014/);
});

test("settings search finds a section by the name of one of its settings", () => {
  const ids = (query: string) => searchSettings(query).flatMap((group) => group.items.map((item) => item.id));
  assert.ok(ids("color palette").includes("appearance"));
  assert.ok(ids("keep-awake tail").includes("retention"));
  assert.ok(ids("OTLP trace sampling").includes("general"));
  for (const query of ["experimental", "experimental features", "experiments", "feature flags", "beta"]) assert.ok(ids(query).includes("experimental"), query);
});
