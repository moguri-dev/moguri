#!/usr/bin/env node
// Verifies the Linux packages built for a release and attaches them to that release after it is published.
import { lstat } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { LINUX_ARCHES, linuxAssetNames, linuxPackageNames, linuxUpdateManifest } from "../linux-package-files.mjs";
import { fileDigest, REPOSITORY } from "./assets.mjs";
import { exactFiles, planUpload, readJson, runAssetCommand, uploadBatch, verifyPackages, verifySigner } from "./attached-assets.mjs";
import { downloadLink, guideLink } from "./notes.mjs";

export { uploadBatch };

/**
 * The folder must hold exactly both architectures' files. Each checksum file, updater manifest and build attestation must name its two
 * packages' exact bytes. `attach` also has the GitHub CLI check who signed the attestation.
 */
export async function verifyLinuxAssets({ dir, version }) {
  const sha256 = await exactFiles({ dir, names: linuxAssetNames(version), platform: "Linux" });
  for (const arch of Object.keys(LINUX_ARCHES)) {
    const names = linuxPackageNames(version, arch), packages = [names.deb, names.appImage];
    await verifyPackages({ dir, sums: names.sums, attestation: names.attestation, packages, sha256 });
    const files = {};
    for (const name of packages) files[name] = { bytes: (await lstat(join(dir, name))).size, sha512: await fileDigest(join(dir, name), "sha512") };
    if (!isDeepStrictEqual(await readJson(join(dir, names.manifest)), linuxUpdateManifest({ version, arch, files }))) throw new Error(`${names.manifest} does not describe the exact bytes of ${names.deb} and ${names.appImage}.`);
  }
  return sha256;
}

/** The same signer the updater accepts (verifyPackageAttestation in moguri-sdk's apps/service/src/update-attestation.ts). */
function verifySigners(dir, version) {
  for (const arch of Object.keys(LINUX_ARCHES)) {
    const names = linuxPackageNames(version, arch);
    verifySigner({ dir, packages: [names.deb, names.appImage], attestation: names.attestation, workflow: "linux-package.yml" });
  }
}

export const attachPlan = (release, version, local) => planUpload(release, linuxAssetNames(version), local);

export function linuxNotes(version) {
  const x64 = linuxPackageNames(version, "x64"), arm64 = linuxPackageNames(version, "arm64");
  return {
    platform: "Linux",
    downloads: [
      `| Debian 12, Ubuntu 22.04 or newer | ${downloadLink(version, x64.deb)}, ${downloadLink(version, arm64.deb, "arm64")} |`,
      `| Other Linux distributions | ${downloadLink(version, x64.appImage)}, ${downloadLink(version, arm64.appImage, "arm64")} |`,
    ].join("\n"),
    install: [
      `1. Download the \`.deb\` (Debian, Ubuntu) or the AppImage (other distributions) and \`${x64.sums}\` from this release. On an arm64 computer, use the \`arm64\` files.`,
      "2. Verify and install the `.deb` in the folder that contains both files:",
      "",
      "   ```sh",
      `   sha256sum --check --ignore-missing ${x64.sums}`,
      `   sudo apt install ./${x64.deb}`,
      "   ```",
      "",
      "   Or verify and start the AppImage:",
      "",
      "   ```sh",
      `   sha256sum --check --ignore-missing ${x64.sums}`,
      `   chmod +x ${x64.appImage}`,
      `   ./${x64.appImage}`,
      "   ```",
      "",
      "Moguri keeps its credentials in your desktop's keyring (GNOME Keyring, KWallet or KeePassXC), which must be unlocked. Ubuntu 23.10 and newer block the AppImage's sandbox, so use the `.deb` there.",
      `The ${guideLink(version, "#linux")} lists everything Linux needs. The packages have no publisher signature; \`gh attestation verify ${x64.deb} --repo ${REPOSITORY}\` proves that this repository's release workflow built them.`,
    ].join("\n"),
    upgrade: "- **Linux:** an AppImage in a folder you can write updates itself. For a `.deb` or any other AppImage, Moguri downloads and verifies the update, then shows the command that installs it.",
    limitations: "- **Linux:** no Sandbox environment, virtual disks or Stainless browser, and local speech is not qualified. Only Debian 12 and Ubuntu are tested.",
    files: [
      `| \`${x64.deb}\`, \`${arm64.deb}\` | Linux: Debian and Ubuntu package with the app, a menu entry and the \`moguri\` command |`,
      `| \`${x64.appImage}\`, \`${arm64.appImage}\` | Linux: AppImage for other distributions |`,
      `| \`${x64.sums}\`, \`${arm64.sums}\` | Linux: SHA-256 of that architecture's two packages |`,
      `| \`${x64.manifest}\`, \`${arm64.manifest}\` | Linux: updater integrity manifest (SHA-512 of the two packages) |`,
      `| \`${x64.attestation}\`, \`${arm64.attestation}\` | Linux: signed build attestation the updater checks |`,
    ].join("\n"),
  };
}

runAssetCommand(import.meta.url, { platform: "Linux", script: "linux-assets.mjs", names: linuxAssetNames, verify: verifyLinuxAssets, verifySigners, notes: linuxNotes });
