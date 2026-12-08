import { isRecord, type Session, type ToolCall } from "@moguri-dev/sdk";

export interface HarnessCommand { id: string; harness: NonNullable<ToolCall["harness"]>; command: string; status: string; output: string; timestamp: string }

/** The shell command an external harness (Claude Code, Codex, ACP agents) ran through its own tool, if the call is one. */
function commandText(call: ToolCall): string | null {
  const input = call.arguments, raw = isRecord(input.rawInput) ? input.rawInput : null;
  const value = typeof input.command === "string" ? input.command : Array.isArray(input.command) ? input.command.join(" ") :
    raw && typeof raw.command === "string" ? raw.command : raw && Array.isArray(raw.command) ? raw.command.join(" ") : null;
  return value?.trim() ? value : null;
}

/** Until a result arrives, the service's tool message starts with the tool's own name ("Bash"), which is not command output. */
function reportedOutput(call: ToolCall, text: string, status: string): string {
  const placeholder = `${call.name}\n`;
  return status !== "completed" && text.startsWith(placeholder) ? text.slice(placeholder.length) : text;
}

export function harnessCommands(session: Pick<Session, "messages" | "turnId">): HarnessCommand[] {
  return session.messages.flatMap((message) => message.role === "assistant" ? (message.toolCalls ?? []).flatMap((call) => {
    const command = commandText(call);
    if (!call.harness || !command) return [];
    const result = session.messages.find((entry) => entry.role === "tool" && entry.id === call.id);
    const status = result ? result.outcome ?? "completed" : session.turnId === message.turnId ? "running" : "not reported";
    return [{ id: call.id, harness: call.harness, command, status, output: reportedOutput(call, result?.text ?? "", status), timestamp: message.timestamp }];
  }) : []);
}
