import assert from "node:assert/strict";
import { test } from "node:test";
import { assetNames } from "../scripts/release/assets.mjs";
import { linuxNotes } from "../scripts/release/linux-assets.mjs";
import { addPlatformNotes, releaseNotes } from "../scripts/release/notes.mjs";
import { windowsNotes } from "../scripts/release/windows-assets.mjs";
import { linuxAssetNames } from "../scripts/linux-package-files.mjs";
import { windowsAssetNames } from "../scripts/windows-package-files.mjs";

const version = "1.2.3", commit = "a".repeat(40);
const mac = releaseNotes({ version, previous: "v1.2.2", commit, changes: "## What's Changed\n* A generated change", hosted: true });
const section = (notes: string, heading: string) => notes.split(`\n## ${heading}\n`)[1]!.split("\n## ")[0]!;
const visible = (notes: string) => notes.replaceAll(/<!--.*?-->/g, "");

test("the macOS notes name no other system until its files are attached", () => {
  assert.doesNotMatch(visible(mac), /Linux|Windows/);
  for (const name of Object.values(assetNames(version))) assert.ok(mac.includes(name), name);
  assert.match(mac, /built by this repository's release workflow/);
  assert.match(releaseNotes({ version, previous: null, commit, changes: "" }), /## Changes\n\nFirst published release[^]*built locally/);
  assert.doesNotMatch(mac, /## Changes\n/);
});

test("every system gets its download, install steps, upgrade, limitations and files, in either order", () => {
  for (const order of [[linuxNotes, windowsNotes], [windowsNotes, linuxNotes]]) {
    const notes = order.reduce((body, platform) => addPlatformNotes(body, platform(version)), mac);
    const intro = notes.split("\n## ")[0]!;
    for (const name of ["macos-arm64.dmg", "linux-x64.deb", "linux-arm64.deb", "linux-x64.AppImage", "linux-arm64.AppImage", "windows-x64.exe"]) {
      assert.ok(intro.includes(`/releases/download/v1.2.3/Moguri-1.2.3-${name})`), name);
    }
    for (const system of ["macOS", "Linux", "Windows"]) {
      assert.equal(notes.split(`\n### ${system}\n`).length, 2, system); assert.ok(section(notes, "Install").includes(`### ${system}\n`), system);
      for (const heading of ["Upgrade", "Known limitations"]) assert.ok(section(notes, heading).includes(`- **${system}:**`), `${heading}: ${system}`);
    }
    for (const name of [...linuxAssetNames(version), ...windowsAssetNames(version)]) assert.ok(section(notes, "Files and verification").includes(name), name);
    // A blank line or a comment inside a table would end it early.
    assert.doesNotMatch(notes, /-->\n\|/); assert.doesNotMatch(notes, /\n\n\| (?!System|File)/);
  }
});

test("a repeated attach changes nothing, and notes edited by hand keep their text and gain the platform", () => {
  const once = addPlatformNotes(mac, linuxNotes(version));
  assert.equal(addPlatformNotes(once, linuxNotes(version)), once);
  assert.equal(addPlatformNotes(once.replaceAll("\n", "\r\n"), linuxNotes(version)), once);
  const edited = addPlatformNotes("Written by hand.", windowsNotes(version));
  assert.match(edited, /^Written by hand\.\n\n### Windows\n/); assert.match(edited, /does not update itself/);
});
