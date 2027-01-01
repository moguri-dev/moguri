const SHELL_LANGUAGES = new Set(["sh", "bash", "zsh", "shell"]);
const TRANSCRIPT_LANGUAGES = new Set(["console", "terminal"]);
// Control characters other than newline can be invisible in the block yet edit the typed line (a raw tab triggers
// completion), and Unicode format/bidi characters can hide or reorder what the block displays.
const HIDDEN_CONTROLS = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u2028\u2029\p{Cf}]/u;

/** The command a fenced shell block asks the user to run, or null when it is not one. A `console`/`terminal` transcript
 * is runnable only when every line is a `$ ` prompt line, so its output is never typed as input. */
export function runnableCommand(language: string | undefined, code: string): string | null {
  const name = language?.toLowerCase();
  if (!name || !SHELL_LANGUAGES.has(name) && !TRANSCRIPT_LANGUAGES.has(name)) return null;
  const lines = code.replace(/\r\n?/g, "\n").replace(/\n+$/, "").split("\n");
  if (TRANSCRIPT_LANGUAGES.has(name) && !lines.every((line) => /^\s*\$ /.test(line) || !line.trim())) return null;
  const command = (TRANSCRIPT_LANGUAGES.has(name) ? lines.map((line) => line.replace(/^\s*\$ /, "")) : lines).join("\n").trim();
  return command && !HIDDEN_CONTROLS.test(command) ? command : null;
}

/** The folder a command moves the terminal to with a leading `cd`, so the user can be warned before running it. */
export function movesTo(command: string): string | null {
  const match = /^cd\s+("[^"]+"|'[^']+'|[^\s;&|]+)/.exec(command.trimStart());
  return match ? match[1]!.replace(/^(["'])(.*)\1$/, "$2") : null;
}

/** Terminal input that types the command and presses Enter, as the user would. */
export const terminalKeystrokes = (command: string) => `${command.replace(/\n/g, "\r")}\r`;

/** A command the user asked to run in one chat's user terminal, bound to that chat's environment. `id` keeps a repeated click a separate run. */
export type TerminalCommand = { id: string; sessionId: string; env: string; text: string };

/** Consoles one chat may fill with Run commands before it has to stop one. */
export const MAX_COMMAND_CONSOLES = 4;
/** The order to look for a free console in: the one on screen, then the newest. */
export const consoleOrder = (ids: readonly string[], shown: string | undefined): string[] =>
  [...ids.filter((id) => id === shown), ...ids.filter((id) => id !== shown).reverse()];
