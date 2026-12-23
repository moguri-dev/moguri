#!/usr/bin/env node
// Verifies the Linux packages built for a release and attaches them to that release after it is published.
import { lstat } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { LINUX_ARCHES, linuxAssetNames, linuxPackageNames, linuxUpdateManifest } from "../linux-package-files.mjs";
import { fileDigest, REPOSITORY } from "./assets.mjs";
import { exactFiles, planUpload, readJson, runAssetCommand, uploadBatch, verifyPackages, verifySigner } from "./attached-assets.mjs";
import { normalizeVersion } from "./version-policy.mjs";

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
  const { tag } = normalizeVersion(version);
  return [
    "## Linux",
    "",
    `Moguri ${version} for Linux on x86-64 and arm64, as a \`.deb\` for Debian 12 and Ubuntu 22.04 or newer and as an AppImage.`,
    "",
    "| Asset | Purpose |",
    "| --- | --- |",
    `| \`${x64.deb}\`, \`${arm64.deb}\` | Debian and Ubuntu package: the app, a menu entry and the \`moguri\` command |`,
    `| \`${x64.appImage}\`, \`${arm64.appImage}\` | AppImage for other distributions |`,
    `| \`${x64.sums}\`, \`${arm64.sums}\` | SHA-256 of that architecture's two packages |`,
    `| \`${x64.manifest}\`, \`${arm64.manifest}\` | Updater integrity manifest (SHA-512 of the two packages) |`,
    `| \`${x64.attestation}\`, \`${arm64.attestation}\` | Signed build attestation the updater checks |`,
    "",
    `Verify with \`sha256sum --check ${x64.sums}\`, then \`sudo apt install ./${x64.deb}\` or \`chmod +x ${x64.appImage}\`.`,
    "An AppImage in a folder you can write updates itself. For a `.deb` or any other AppImage, Moguri downloads and verifies the update, then shows the command that installs it.",
    `The [installation guide](https://github.com/${REPOSITORY}/blob/${tag}/docs/installation.md#linux) lists what Linux needs and what is unsupported there.`,
    `The packages have no publisher signature. A build attestation proves this repository's release workflow made them: \`gh attestation verify ${x64.deb} --repo ${REPOSITORY}\`.`,
  ].join("\n");
}

runAssetCommand(import.meta.url, { platform: "Linux", script: "linux-assets.mjs", names: linuxAssetNames, verify: verifyLinuxAssets, verifySigners, notes: linuxNotes });
