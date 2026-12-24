#!/usr/bin/env node
// Verifies the Windows installer built for a release and attaches it to that release after it is published.
import { windowsAssetNames, windowsPackageNames } from "../windows-package-files.mjs";
import { REPOSITORY } from "./assets.mjs";
import { exactFiles, runAssetCommand, verifyPackages, verifySigner } from "./attached-assets.mjs";
import { downloadLink, guideLink } from "./notes.mjs";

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
  const names = windowsPackageNames(version);
  return {
    platform: "Windows",
    downloads: `| Windows 11, Windows Server 2025 (x64) | ${downloadLink(version, names.installer)} |`,
    install: [
      "1. Install [Git for Windows](https://gitforwindows.org) if you don't have it. Local sessions run their commands in its Bash.",
      `2. Download \`${names.installer}\` and \`${names.sums}\` from this release.`,
      "3. Verify the download in PowerShell, in the folder that contains both files. It must print `True`:",
      "",
      "   ```powershell",
      `   (Get-FileHash .\\${names.installer}).Hash -eq (Get-Content .\\${names.sums}).Split(' ')[0]`,
      "   ```",
      "",
      "4. Run the installer. It needs no administrator rights. It has no publisher signature, so SmartScreen says **Windows protected your PC**.",
      "   Only for a download whose checksum you verified: choose **More info**, then **Run anyway**.",
      "",
      `The ${guideLink(version, "#windows")} lists everything Windows needs. \`gh attestation verify .\\${names.installer} --repo ${REPOSITORY}\` proves that this repository's release workflow built the installer.`,
    ].join("\n"),
    upgrade: "- **Windows:** Moguri does not update itself on Windows. Run the newer installer over the old version; your data stays.",
    limitations: "- **Windows:** x64 only. No Sandbox environment, virtual disks or Stainless browser, and local speech is not qualified. The installer is not signed.",
    files: [
      `| \`${names.installer}\` | Windows: installer for your Windows user, with a Start menu entry and an uninstaller |`,
      `| \`${names.sums}\` | Windows: SHA-256 of the installer |`,
      `| \`${names.attestation}\` | Windows: signed build attestation |`,
    ].join("\n"),
  };
}

runAssetCommand(import.meta.url, { platform: "Windows", script: "windows-assets.mjs", names: windowsAssetNames, verify: verifyWindowsAssets, verifySigners, notes: windowsNotes });
