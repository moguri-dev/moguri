import { isAbsolute } from "node:path";
import { changeUserPath, pathWithout, registryUserPath } from "./user-path.ts";

/** Run by the uninstaller: takes the command's folder off the user's PATH if Settings put it there. */
const folder = process.argv[2];
if (!folder || !isAbsolute(folder)) throw new Error("Name the folder to take off PATH.");
await changeUserPath(registryUserPath(), (text) => pathWithout(text, folder));
