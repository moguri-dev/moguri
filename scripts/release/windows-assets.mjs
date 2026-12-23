#!/usr/bin/env node
// Verifies the Windows installer built for a release and attaches it to that release after it is published.
import { windowsAssetNames, windowsPackageNames } from "../windows-package-files.mjs";
import { REPOSITORY } from "./assets.mjs";
import { exactFiles, runAssetCommand, verifyPackages, verifySigner } from "./attached-assets.mjs";
import { normalizeVersion } from "./version-policy.mjs";

/** The folder must hold exactly the installer, its checksum file and a build attestation, which must both name its exact bytes. */
export async function verifyWindowsAssets({ dir, version }) {
  const names = windowsPackageNames(version), sha256 = await exactFiles({ dir, names: windowsAssetNames(version), platform: "Windows" });
  await verifyPackages({ dir, sums: names.sums, attestation: names.attestation, packages: [names.installer], sha256 });
  return sha256;
}

function verifySigners(dir, version) {
  const names = windowsPackageNames(version);
  verifySigner({ dir, packages: [names.installer], attestation: names.attestation, workflow: "windows-package.yml" });
}

export function windowsNotes(version) {
  const names = windowsPackageNames(version), { tag } = normalizeVersion(version);
  return [
    "## Windows",
    "",
    `Moguri ${version} for Windows 11 and Windows Server 2025 on x64. Local sessions need [Git for Windows](https://gitforwindows.org).`,
    "",
    "| Asset | Purpose |",
    "| --- | --- |",
    `| \`${names.installer}\` | Installer for your Windows user, with no administrator rights: the app, a Start menu entry, an uninstaller and the \`moguri\` command |`,
    `| \`${names.sums}\` | SHA-256 of the installer |`,
    `| \`${names.attestation}\` | Signed build attestation |`,
    "",
    "The installer has no publisher signature, so Windows SmartScreen warns before it runs. Check it first in PowerShell:",
    "",
    "```powershell",
    `(Get-FileHash .\\${names.installer}).Hash -eq (Get-Content .\\${names.sums}).Split(' ')[0]`,
    `gh attestation verify .\\${names.installer} --repo ${REPOSITORY}`,
    "```",
    "",
    "Moguri does not update itself on Windows. Run a newer installer over this version; your data stays.",
    `The [installation guide](https://github.com/${REPOSITORY}/blob/${tag}/docs/installation.md#windows) lists what Windows needs and what is unsupported there.`,
  ].join("\n");
}

runAssetCommand(import.meta.url, { platform: "Windows", script: "windows-assets.mjs", names: windowsAssetNames, verify: verifyWindowsAssets, verifySigners, notes: windowsNotes });
