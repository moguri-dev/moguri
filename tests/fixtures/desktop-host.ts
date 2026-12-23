import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hostWords, paintsWhileHidden } from "../../apps/desktop/src/host-platform.ts";
import { linuxLocalRuntime } from "../../scripts/linux-support.mjs";

/** Hidden desktop windows run on macOS and, with a display server such as Xvfb, on Linux. */
export const desktopHost = process.platform === "darwin" || process.platform === "linux";
export const DESKTOP_HOST_REASON = "Hidden desktop windows run on macOS and Linux.";

/** Local sessions run on macOS, and on Linux once the pinned SDK has the Linux Local runtime (scripts/linux-support.mjs). */
export const localRuntime = process.platform === "darwin" || process.platform === "linux" && linuxLocalRuntime();
export const LOCAL_RUNTIME_REASON = "Local sessions run on macOS, and on Linux from the SDK release named by LINUX_LOCAL_SDK in scripts/linux-support.mjs.";

/** Features only macOS has. Other hosts show them as unsupported, which tests/e2e/linux-host.spec.ts checks. */
export const macOnly = process.platform !== "darwin";
export const MAC_ONLY_REASON = {
  sandbox: "Sandbox Env needs the macOS virtualization the SDK uses; other hosts report it as unsupported.",
  updates: "This stages a generated macOS app; the SDK covers Linux packages, and tests/e2e/manual-updates.spec.ts covers what each host shows.",
  stainless: "Stainless is a macOS browser; other hosts show the service's reason instead.",
} as const;

/** The words this host's app uses for its computer, tray, file manager and keys. */
export const words = hostWords(process.platform);

/** A hidden test window is never mapped on macOS. On Linux it is mapped on the virtual display, because only a mapped window paints. */
export const hiddenWindowsAreMapped = !paintsWhileHidden(process.platform);

/** Playwright adds this to every Electron it launches on Linux, where a checkout has no setuid sandbox helper; a spec that spawns Electron itself must too. */
export const electronSpawnArguments = process.platform === "linux" ? ["--no-sandbox"] : [];

/**
 * The temporary folder to give a launched app. Chromium on Linux keeps its singleton socket there and a socket path
 * holds at most 107 bytes, so a long fixture folder cannot be used; macOS keeps the fixture folder.
 */
export async function appTemporaryFolder(fixtureFolder: string): Promise<{ path: string; remove: () => Promise<void> }> {
  if (process.platform === "darwin") return { path: fixtureFolder, remove: async () => {} };
  const path = await mkdtemp(join(tmpdir(), "moguri-app-"));
  return { path, remove: () => rm(path, { recursive: true, force: true }) };
}
