import { createHash } from "node:crypto";
import { readFile, realpath, stat } from "node:fs/promises";
import { basename, dirname, isAbsolute, join } from "node:path";
import type { CliInstaller, CliInstallationStatus } from "./cli-installation.ts";
import { changeUserPath, pathHas, pathWith, pathWithout, type UserPathStore, type UserPathValue } from "./user-path.ts";

const MISSING = "Moguri: the bundled Node runtime or CLI is missing. Reinstall Moguri.";

/**
 * moguri.cmd for cmd.exe and PowerShell. The batch file ends (the jump to a missing label) before the command starts on the same line, as in
 * npm's own launchers, so Ctrl+C in the TUI is not followed by "Terminate batch job (Y/N)?".
 */
export function windowsCommandLauncher(): string {
  return ["@echo off", "setlocal DisableDelayedExpansion",
    String.raw`set "MOGURI_NODE=%~dp0..\resources\app\node_modules\node\bin\node.exe"`,
    String.raw`set "MOGURI_CLI=%~dp0..\resources\app\dist\cli.mjs"`,
    'if not exist "%MOGURI_NODE%" goto missing', 'if not exist "%MOGURI_CLI%" goto missing',
    'endlocal & goto #_undefined_# 2>nul || "%MOGURI_NODE%" "%MOGURI_CLI%" %*',
    ":missing", `echo ${MISSING} 1>&2`, "exit /b 127", ""].join("\r\n");
}

/** The same command for Git Bash, whose lookup does not run .cmd files. Arguments such as /help must reach Moguri unchanged, so path conversion is off. */
export function gitBashLauncher(): string {
  return `#!/bin/sh
here=$(CDPATH= cd -P -- "$(dirname -- "$0")/../resources/app" 2>/dev/null && pwd -W)
if [ -z "$here" ] || [ ! -f "$here/node_modules/node/bin/node.exe" ] || [ ! -f "$here/dist/cli.mjs" ]; then
  printf '%s\\n' '${MISSING}' >&2
  exit 127
fi
MSYS2_ARG_CONV_EXCL='*' exec "$here/node_modules/node/bin/node.exe" "$here/dist/cli.mjs" "$@"
`;
}

const missing = (error: unknown) => error instanceof Error && "code" in error && ["ENOENT", "ENOTDIR", "EACCES", "EPERM"].includes(String(error.code));
const digest = (value: UserPathValue | null) => createHash("sha256").update(JSON.stringify([value?.kind ?? null, value?.text ?? null])).digest("hex");

/** The installer puts the command in its own folder, <install>\bin. Installing it means putting that folder on the user's PATH; no file changes. */
export class WindowsCliInstallation implements CliInstaller {
  readonly path: string;
  private readonly appRoot: string | null;
  private readonly store: UserPathStore;

  constructor(appRoot: string | null, folder: string, store: UserPathStore) {
    if (!isAbsolute(folder) || appRoot !== null && !isAbsolute(appRoot)) throw new Error("Command installation requires explicit absolute application paths.");
    this.appRoot = appRoot; this.store = store;
    this.path = join(folder, "moguri.cmd");
  }

  private async unavailable(): Promise<string | null> {
    if (!this.appRoot) return "Install the command from a packaged Moguri app, not an unpackaged development client.";
    try {
      const root = await realpath(this.appRoot), folder = await realpath(dirname(this.path));
      if (basename(root) !== "app" || basename(dirname(root)) !== "resources" || folder !== join(root, "..", "..", "bin")) return "The running app does not have the expected bundled resources layout.";
      for (const file of [join(root, "node_modules", "node", "bin", "node.exe"), join(root, "dist", "cli.mjs")]) if (!(await stat(file)).isFile()) return `${file} is not a file. Reinstall Moguri.`;
      if (await readFile(this.path, "utf8") !== windowsCommandLauncher() || await readFile(join(folder, "moguri"), "utf8") !== gitBashLauncher()) return "The app's bundled command is incomplete. Reinstall Moguri before adding it to PATH.";
      return null;
    } catch (error) {
      if (!missing(error)) throw error;
      return `The app's bundled command is incomplete. Reinstall Moguri. ${error instanceof Error ? error.message : ""}`.trim();
    }
  }

  async status(): Promise<CliInstallationStatus> {
    const reason = await this.unavailable(), value = this.store.read(), onPath = pathHas(value?.text ?? "", dirname(this.path));
    const detail = onPath ? "The moguri command is on your PATH." : "The moguri command is not on your PATH.";
    return { path: this.path, available: reason === null, state: onPath ? reason === null ? "installed" : "stale" : "absent", onPath,
      detail: reason === null ? detail : `${reason} ${detail}`, digest: onPath ? digest(value) : null };
  }

  async install(): Promise<CliInstallationStatus> {
    const before = await this.status();
    if (!before.available) throw new Error(before.detail);
    await changeUserPath(this.store, (text) => pathWith(text, dirname(this.path)));
    return this.status();
  }

  async remove(expectedDigest: string): Promise<CliInstallationStatus> {
    const value = this.store.read();
    if (!pathHas(value?.text ?? "", dirname(this.path)) || digest(value) !== expectedDigest) throw new Error("Your PATH changed since it was read. Refresh before removing the command; nothing was changed.");
    await changeUserPath(this.store, (text) => pathWithout(text, dirname(this.path)), value);
    return this.status();
  }
}
