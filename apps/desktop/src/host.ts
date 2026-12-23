import { hostKind, hostShortcutLabel, hostWords } from "./host-platform.ts";

/** The renderer's host. Outside a desktop window (server rendering in unit tests) it is macOS, the original wording. */
export const hostPlatform: string = typeof window === "undefined" ? "darwin" : window.moguri?.platform ?? "darwin";
export const hostIs = hostKind(hostPlatform);
/** Words for this machine and its desktop: `host.thisComputer`, `host.tray`, `host.keychain`. */
export const host = hostWords(hostPlatform);
/** A shortcut as this host's keyboard names it. */
export const shortcutText = (value: string): string => hostShortcutLabel(value, hostPlatform);
