import { createRequire } from "node:module";

/** Electron downloads itself on first use. Doing that here keeps two workers from unpacking it at the same time, which starts a half-written app. */
export default function installElectronOnce(): void {
  if (!process.env.MOGURI_TEST_APP) createRequire(import.meta.url)("electron");
}
