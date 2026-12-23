import { isHostPath } from "@moguri-dev/sdk";

/** Whether `path` starts with a Windows drive, as in `C:\Users` or `C:/Users`. */
const onDrive = (path: string): boolean => !path.startsWith("/") && isHostPath(path);
/** `child` (written with `/`) inside `base`, spelled the way the host of `base` spells paths. */
export function joinHostPath(base: string, child: string): string {
  return onDrive(base) ? `${base.replace(/[\\/]$/, "")}\\${child.replaceAll("/", "\\")}` : `${base.replace(/\/$/, "")}/${child}`;
}

/** Expands a leading `~` and strips quotes around a pasted path. Other characters, including spaces, are kept exactly. */
export function localPath(value: string, home = window.moguri?.homeDirectory ?? ""): string {
  const trimmed = value.replace(/^(['"])(.*)\1$/, "$2");
  if (!home) return trimmed;
  if (trimmed === "~") return home;
  return trimmed.startsWith("~/") || onDrive(home) && trimmed.startsWith("~\\") ? joinHostPath(home, trimmed.slice(2)) : trimmed;
}
