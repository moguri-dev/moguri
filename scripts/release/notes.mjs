#!/usr/bin/env node
// Composes GitHub Release notes from GitHub's generated change list. Linux and Windows packages are attached after the release is
// published, so their parts go into the open slots of these notes then, and the notes never name a download that is not there.
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { assetNames, REPOSITORY } from "./assets.mjs";
import { normalizeVersion } from "./version-policy.mjs";

/** Where each part of a platform's notes goes. `downloads` and `files` are table rows; `install` is the text under the platform's heading. */
const PARTS = ["downloads", "install", "upgrade", "limitations", "files"];
const slot = (part) => `<!-- more ${part} -->`;

export const downloadLink = (version, name, label = name) => `[${label}](https://github.com/${REPOSITORY}/releases/download/${normalizeVersion(version).tag}/${name})`;
export const guideLink = (version, anchor = "") => `[installation guide](https://github.com/${REPOSITORY}/blob/${normalizeVersion(version).tag}/docs/installation.md${anchor})`;

/** Adds one platform to published notes, once. Notes whose slots someone removed by hand get the whole platform at the end. */
export function addPlatformNotes(body, { platform, ...parts }) {
  const notes = body.replaceAll("\r\n", "\n").trimEnd(), heading = `### ${platform}\n`;
  if (notes.includes(heading)) return `${notes}\n`;
  const install = `${heading}\n${parts.install}\n`;
  if (!PARTS.every((part) => notes.includes(slot(part)))) {
    return `${notes}\n\n${install}\n${parts.upgrade}\n${parts.limitations}\n\n| File | Purpose |\n| --- | --- |\n${parts.files}\n`;
  }
  return `${PARTS.reduce((text, part) => text.replace(slot(part), () => `${part === "install" ? install : parts[part]}\n${slot(part)}`), notes)}\n`;
}

export function releaseNotes({ version, previous, commit, changes, hosted = false }) {
  const { tag, prerelease } = normalizeVersion(version), names = assetNames(version);
  const docs = (path) => `https://github.com/${REPOSITORY}/blob/${tag}/${path}`, listed = changes.trim();
  return [
    `Moguri ${version}. Pick the download for your system:`,
    "",
    "| System | Download |",
    "| --- | --- |",
    `| macOS on Apple silicon | ${downloadLink(version, names.dmg)} |`,
    slot("downloads"),
    "",
    prerelease ? "> [!WARNING]\n> This is a beta prerelease. Expect breaking changes, and keep backups of work you care about.\n" : "",
    /^## /m.test(listed) ? "" : "## Changes",
    "",
    listed || (previous ? `See the commits since ${previous}.` : "First published release."),
    "",
    "## Install",
    "",
    `The ${guideLink(version)} covers first use, the \`moguri\` command line tool, upgrades, troubleshooting and removal.`,
    "",
    "### macOS",
    "",
    `1. Download \`${names.dmg}\` and \`${names.sums}\` from this release.`,
    "2. Verify the download in the folder that contains both files:",
    "",
    "   ```sh",
    `   shasum -a 256 --check --ignore-missing ${names.sums}`,
    "   ```",
    "",
    "3. Open the DMG and drag **Moguri** onto **Applications**.",
    "4. Open Moguri from Applications. This build is ad-hoc signed and **not notarized**, so macOS blocks the first launch.",
    "   Only for a download whose checksum you verified: open **System Settings > Privacy & Security**, click **Open Anyway**, then confirm **Open**",
    "   ([Apple's guidance](https://support.apple.com/en-us/102445)). Never disable Gatekeeper globally.",
    "",
    slot("install"),
    "",
    "## Upgrade",
    "",
    "- **macOS:** Moguri checks this repository's public releases at startup and every four hours, with no token, and verifies the ZIP against the integrity manifest. You confirm the install and restart under Settings > General > GitHub updates. To upgrade by hand, quit Moguri and install the new DMG over the old app.",
    slot("upgrade"),
    "",
    "Moguri migrates its local state forward on first start. Migrations are one-way: an older Moguri refuses newer state rather than deleting it, so downgrading is not supported.",
    "",
    "## Known limitations",
    "",
    "- **macOS:** Apple silicon only. Builds are ad-hoc signed, not Developer ID signed or notarized.",
    slot("limitations"),
    "",
    `Milestone record and unavailable capabilities: [remaining milestone gaps](${docs("docs/remaining-milestone-gaps.md")}).`,
    "",
    "## Files and verification",
    "",
    `The macOS files were built ${hosted ? `by this repository's release workflow from \`${commit}\`` : `locally from \`${commit}\` by \`scripts/release.sh\``}. The workflow checked the checksums, GitHub asset digests, provenance, update manifest, DMG layout and app bundle identity before publishing.`,
    "This proves the uploaded bytes are consistent with this tag. It does not prove they reproduce bit-for-bit from source.",
    "",
    "| File | Purpose |",
    "| --- | --- |",
    `| \`${names.dmg}\` | macOS: drag-to-Applications installer |`,
    `| \`${names.zip}\` | macOS: in-app updater archive |`,
    `| \`${names.manifest}\` | macOS: updater integrity manifest (SHA-512 of the ZIP and app bundle) |`,
    `| \`${names.provenance}\` | macOS: source commit, tree and per-file SHA-256 |`,
    `| \`${names.sums}\` | macOS: SHA-256 of the four files above |`,
    slot("files"),
    "",
    `Third-party licenses: [docs/third-party.md](${docs("docs/third-party.md")}), and \`THIRD_PARTY_NOTICES.md\` in the installed app.`,
  ].filter((line, index, lines) => !(line === "" && lines[index - 1] === "")).join("\n").trimEnd() + "\n";
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const { values } = parseArgs({ options: { version: { type: "string" }, previous: { type: "string" }, commit: { type: "string" }, changes: { type: "string" } } });
  try {
    if (!values.version || !/^[0-9a-f]{40}$/.test(values.commit ?? "")) throw new Error("Usage: notes.mjs --version V --commit SHA [--previous TAG] [--changes FILE]");
    const changes = values.changes ? await readFile(values.changes, "utf8") : "";
    process.stdout.write(releaseNotes({ version: values.version, previous: values.previous && values.previous !== "none" ? values.previous : null, commit: values.commit, changes }));
  } catch (error) {
    process.stderr.write(`ERROR: ${error.message}\n`); process.exit(1);
  }
}
