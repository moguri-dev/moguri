import { execFileSync } from "node:child_process";
import { rm } from "node:fs/promises";
import { resolve } from "node:path";

export const onWindows = process.platform === "win32";
/** Skips a test on Windows because what it checks does not exist there, and says what that is. A test that merely fails there is a defect, not a reason. */
export const notOnWindows = (reason: string): { skip: string | false } => ({ skip: onWindows && `Not on Windows: ${reason}` });
/** The same skip as the two arguments of Playwright's test.skip. */
export const skipping = ({ skip }: { skip: string | false }): [boolean, string] => [skip !== false, skip || ""];

export const posixCommand = notOnWindows("it checks the shell launcher of macOS and Linux. tests/windows-cli-installation.test.ts checks the Windows command.");
export const releaseMachine = notOnWindows("releases are prepared on a Mac or a Linux runner.");
export const remoteHost = notOnWindows("it starts a whole Remote host, which is a Mac or Linux computer.");
export const virtualDisk = notOnWindows("Moguri has no virtual disk there. tests/e2e/windows-host.spec.ts checks that Windows says so.");
export const packageUpdates = notOnWindows("an update replaces a macOS or Linux package. tests/e2e/windows-host.spec.ts checks what Windows shows instead.");

/** `path` as an invented path of this host: `/generated/x` is `C:\generated\x` on Windows. */
export const hostPath = (path: string): string => onWindows ? `C:${path.replaceAll("/", "\\")}` : path;
/** How JSON shown in the app spells a path. */
export const jsonPath = (path: string): string => JSON.stringify(path).slice(1, -1);
/** Prints the working folder. Git Bash's own `pwd` shows a mounted spelling such as `/tmp/...`, so Windows asks for the drive path. */
export const printFolder = onWindows ? "pwd -W" : "pwd";
/** How `printFolder` spells a folder. */
export const printedFolder = (path: string): string => onWindows ? path.replaceAll("\\", "/") : path;

/** Removes a generated folder. Windows keeps a file or folder busy for a moment after the process that used it ends. */
export const removeGenerated = (path: string): Promise<void> => rm(path, { recursive: true, force: true, maxRetries: 15, retryDelay: 100 });

/** A POSIX shell for a generated console: /bin/sh, or on Windows the one of Git for Windows, which Local needs there anyway. */
export const posixShell = onWindows ? resolve(execFileSync("git", ["--exec-path"], { encoding: "utf8" }).trim(), "..", "..", "..", "bin", "sh.exe") : "/bin/sh";
