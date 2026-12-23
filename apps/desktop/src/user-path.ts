import { createRequire } from "node:module";

/** The user's own Path value as the registry holds it: unexpanded, with the type Windows needs to read it back the same way. */
export interface UserPathValue { text: string; kind: "string" | "expandable" }
export interface UserPathStore {
  /** Null when the user has no Path value of their own. */
  read(): UserPathValue | null;
  /** Writes the whole value and tells running programs, so terminals opened afterwards see it. */
  write(value: UserPathValue): Promise<void>;
}

/** Windows cuts off an environment variable after this many characters. */
const MAX_PATH_VARIABLE = 32_767;

/** One entry as Windows would look it up: unquoted, expanded, without a trailing separator or letter case. */
function comparable(entry: string, env: NodeJS.ProcessEnv): string {
  const expanded = entry.trim().replace(/^"(.*)"$/, "$1").replace(/%([^%]+)%/g, (whole, name: string) =>
    Object.entries(env).find(([key]) => key.toLowerCase() === name.toLowerCase())?.[1] ?? whole);
  return expanded.replaceAll("/", "\\").replace(/(?<!^[A-Za-z]:)\\+$/, "").toLowerCase();
}
const names = (entry: string, folder: string, env: NodeJS.ProcessEnv): boolean => entry.trim() !== "" && comparable(entry, env) === comparable(folder, env);

export const pathHas = (text: string, folder: string, env: NodeJS.ProcessEnv = process.env): boolean => text.split(";").some((entry) => names(entry, folder, env));

/** `text` with `folder` at its end. Every existing character stays as it is. */
export function pathWith(text: string, folder: string, env: NodeJS.ProcessEnv = process.env): string {
  if (/[;%"\0\r\n]/.test(folder)) throw new Error(`Windows can't keep ${folder} on PATH because of a character in its name. PATH was not changed.`);
  if (pathHas(text, folder, env)) return text;
  const next = `${text}${text && !text.endsWith(";") ? ";" : ""}${folder}`;
  if (next.length > MAX_PATH_VARIABLE) throw new Error(`Your PATH is ${text.length} characters long and Windows allows ${MAX_PATH_VARIABLE}. It was not changed. Remove entries you no longer need, then try again.`);
  return next;
}
/** `text` without `folder`. Every other entry stays as it is. */
export const pathWithout = (text: string, folder: string, env: NodeJS.ProcessEnv = process.env): string =>
  text.split(";").filter((entry) => !names(entry, folder, env)).join(";");

const HKEY_CURRENT_USER = -0x7fffffff, KEY_READ_WRITE = 0x20019 | 0x20006, REG_SZ = 1, REG_EXPAND_SZ = 2;
const ERROR_FILE_NOT_FOUND = 2, ERROR_MORE_DATA = 234;
const HWND_BROADCAST = 0xffff, WM_SETTINGCHANGE = 0x1a, SMTO_ABORTIFHUNG = 2;

type Call = ((...values: unknown[]) => number) & { async: (...values: unknown[]) => void };

/** The Path value under HKEY_CURRENT_USER\Environment. `setx` is not used because it cuts the value at 1024 characters and changes its type. */
export function registryUserPath(key = "Environment"): UserPathStore {
  if (process.platform !== "win32") throw new Error("The user PATH in the registry exists on Windows only.");
  const koffi = createRequire(import.meta.url)("koffi") as typeof import("koffi");
  const registry = koffi.load("advapi32.dll"), user = koffi.load("user32.dll");
  const bind = (library: typeof registry, name: string, result: string, parameters: string[]) => library.func("__stdcall", name, result, parameters) as unknown as Call;
  const create = bind(registry, "RegCreateKeyExW", "uint32_t", ["intptr_t", "str16", "uint32_t", "void *", "uint32_t", "uint32_t", "void *", "void *", "void *"]);
  const query = bind(registry, "RegQueryValueExW", "uint32_t", ["intptr_t", "str16", "void *", "void *", "void *", "void *"]);
  const set = bind(registry, "RegSetValueExW", "uint32_t", ["intptr_t", "str16", "uint32_t", "uint32_t", "void *", "uint32_t"]);
  const close = bind(registry, "RegCloseKey", "uint32_t", ["intptr_t"]);
  const broadcast = bind(user, "SendMessageTimeoutW", "intptr_t", ["intptr_t", "uint32_t", "uintptr_t", "str16", "uint32_t", "uint32_t", "void *"]);
  const checked = (call: string, status: number) => { if (status) throw new Error(`Your PATH could not be ${call === "RegSetValueExW" ? "changed" : "read"}: ${call} failed with Windows error ${status}.`); };
  const withKey = <T>(use: (handle: bigint) => T): T => {
    const handle = Buffer.alloc(8);
    checked("RegCreateKeyExW", create(HKEY_CURRENT_USER, key, 0, null, 0, KEY_READ_WRITE, null, handle, null));
    const opened = handle.readBigInt64LE();
    try { return use(opened); } finally { close(opened); }
  };
  const read = (): UserPathValue | null => withKey((handle) => {
    const type = Buffer.alloc(4), size = Buffer.alloc(4);
    for (;;) {
      const asked = query(handle, "Path", null, type, null, size);
      if (asked === ERROR_FILE_NOT_FOUND) return null;
      checked("RegQueryValueExW", asked);
      const data = Buffer.alloc(size.readUInt32LE() + 2);
      size.writeUInt32LE(data.length);
      const status = query(handle, "Path", null, type, data, size);
      if (status === ERROR_MORE_DATA) continue;
      checked("RegQueryValueExW", status);
      const kind = type.readUInt32LE();
      if (kind !== REG_SZ && kind !== REG_EXPAND_SZ) throw new Error(`Your PATH is stored in the registry with the unexpected type ${kind}. It was not changed.`);
      return { text: data.subarray(0, size.readUInt32LE()).toString("utf16le").replace(/\0.*$/s, ""), kind: kind === REG_SZ ? "string" : "expandable" };
    }
  });
  return {
    read,
    async write(value) {
      const data = Buffer.from(`${value.text}\0`, "utf16le");
      withKey((handle) => checked("RegSetValueExW", set(handle, "Path", 0, value.kind === "string" ? REG_SZ : REG_EXPAND_SZ, data, data.length)));
      const written = read();
      if (written?.text !== value.text || written.kind !== value.kind) throw new Error("Your PATH does not hold the value that was just written. Check it under Environment Variables in Windows Settings.");
      // Asynchronous, because this waits for every top-level window, Moguri's own included. A program that ignores it sees the change after a restart.
      const reply = Buffer.alloc(8);
      await new Promise<void>((done, fail) => broadcast.async(HWND_BROADCAST, WM_SETTINGCHANGE, 0, "Environment", SMTO_ABORTIFHUNG, 1000, reply,
        (error: Error | null) => { if (error) fail(error); else done(); }));
    },
  };
}

/** Changes the user's PATH only when `expected` is still its value, so an edit made elsewhere is never overwritten. */
export async function changeUserPath(store: UserPathStore, change: (text: string) => string, expected?: UserPathValue | null): Promise<void> {
  const current = store.read();
  if (expected !== undefined && (current?.text !== expected?.text || current?.kind !== expected?.kind)) throw new Error("Your PATH changed since it was read. Nothing was written; refresh and try again.");
  const text = change(current?.text ?? "");
  if (text === (current?.text ?? "")) return;
  await store.write({ text, kind: current?.kind ?? "expandable" });
}
