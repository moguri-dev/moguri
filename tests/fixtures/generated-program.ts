import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, linkSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { onWindows } from "./windows.ts";

const quoted = (value: string) => `'${value.replaceAll("'", "'\\''")}'`;

// Windows starts only real executables without a shell, so one small launcher is built once and linked under each program's name.
const LAUNCHER = `const {spawnSync}=require("node:child_process");const {readFileSync}=require("node:fs");
const {command,args}=JSON.parse(readFileSync(process.execPath+".json","utf8"));
const result=spawnSync(command,[...args,...process.argv.slice(2)],{stdio:"inherit",windowsHide:true});
if(result.error)console.error(result.error.message);process.exit(result.status??1);`;
function launcher(): string {
  const directory = join(tmpdir(), `moguri-generated-launcher-${process.version}`), path = join(directory, "launcher.exe");
  if (existsSync(path)) return path;
  mkdirSync(directory, { recursive: true });
  const name = `launcher-${process.pid}`, output = join(directory, `${name}.exe`);
  writeFileSync(join(directory, `${name}.cjs`), LAUNCHER);
  writeFileSync(join(directory, `${name}.json`), JSON.stringify({ main: join(directory, `${name}.cjs`), output, disableExperimentalSEAWarning: true }));
  execFileSync(process.execPath, ["--build-sea", join(directory, `${name}.json`)], { stdio: ["ignore", "ignore", "inherit"], windowsHide: true });
  renameSync(output, path);
  return path;
}

/** Creates a program at `path` (plus `.exe` on Windows) that runs a Node.js file, and returns the path to run. */
export function generatedProgram(path: string, script: string): string {
  if (!onWindows) {
    writeFileSync(path, `#!/bin/sh\nexec ${quoted(process.execPath)} ${quoted(script)} "$@"\n`, { mode: 0o755 });
    return path;
  }
  const executable = `${path}.exe`;
  // A hard link saves 90 MiB per program but cannot cross to another drive.
  try { linkSync(launcher(), executable); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "EXDEV") throw error; copyFileSync(launcher(), executable); }
  writeFileSync(`${executable}.json`, JSON.stringify({ command: process.execPath, args: [script] }));
  return executable;
}
