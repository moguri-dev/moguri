const SHELL_LANGUAGES = new Set(["sh", "bash", "zsh", "shell", "console", "terminal"]);

/** The command a fenced shell block asks the user to run, or null for other languages. `console` blocks drop their `$ ` prompts. */
export function runnableCommand(language: string | undefined, code: string): string | null {
  const name = language?.toLowerCase();
  if (!name || !SHELL_LANGUAGES.has(name)) return null;
  const lines = code.replace(/\r\n?/g, "\n").replace(/\n+$/, "").split("\n");
  const command = (name === "console" ? lines.map((line) => line.replace(/^\s*\$ /, "")) : lines).join("\n").trim();
  return command || null;
}

/** The folder a command moves the terminal to with a leading `cd`, so the user can be warned before running it. */
export function movesTo(command: string): string | null {
  const match = /^cd\s+("[^"]+"|'[^']+'|[^\s;&|]+)/.exec(command.trimStart());
  return match ? match[1]!.replace(/^(["'])(.*)\1$/, "$2") : null;
}

/** Terminal input that types the command and presses Enter, as the user would. */
export const terminalKeystrokes = (command: string) => `${command.replace(/\n/g, "\r")}\r`;

/** A command the user asked to run in one chat's user terminal. `id` keeps a repeated click a separate run. */
export type TerminalCommand = { id: string; sessionId: string; text: string };
