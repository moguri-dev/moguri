import assert from "node:assert/strict";
import test from "node:test";
import type { Session } from "@moguri-dev/sdk";
import { harnessCommands } from "../apps/desktop/src/harness-commands.ts";

const session = (outcome: string | undefined, text: string, harness: string | undefined = "claude-agent") => ({ turnId: "generated-turn", messages: [
  { id: "generated-message", role: "assistant", text: "", timestamp: "2026-01-01T00:00:00.000Z", turnId: "generated-turn",
    toolCalls: [{ id: "generated-call", name: "Bash", arguments: { command: "printf generated" }, harness }] },
  { id: "generated-call", role: "tool", text, outcome, timestamp: "2026-01-01T00:00:00.000Z", turnId: "generated-turn" },
] }) as unknown as Session;

test("a harness tool's name is never shown as the command's output", () => {
  assert.deepEqual(harnessCommands(session("running", "Bash\n")).map(({ status, output }) => [status, output]), [["running", ""]]);
  assert.equal(harnessCommands(session("running", "Bash\nfirst line\n"))[0]!.output, "first line\n");
  assert.equal(harnessCommands(session("partial", "Bash\n"))[0]!.output, "");
  assert.equal(harnessCommands(session("completed", "Bash\nreal output"))[0]!.output, "Bash\nreal output");
});

test("only harness-owned calls with a command are listed", () => {
  const native = session("completed", "generated"); delete native.messages[0]!.toolCalls![0]!.harness;
  assert.deepEqual(harnessCommands(native), []);
});
