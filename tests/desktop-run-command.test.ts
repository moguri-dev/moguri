import assert from "node:assert/strict";
import test from "node:test";
import { movesTo, runnableCommand, terminalKeystrokes } from "../apps/desktop/src/run-command.ts";

test("only fenced shell blocks offer a runnable command, and console prompts are dropped", () => {
  assert.equal(runnableCommand("bash", "npm run build\n"), "npm run build");
  assert.equal(runnableCommand("SH", "ls"), "ls");
  assert.equal(runnableCommand("console", "$ npm ci\n$ npm test"), "npm ci\nnpm test");
  assert.equal(runnableCommand("ts", "const generated = 1;"), null);
  assert.equal(runnableCommand(undefined, "ls"), null);
  assert.equal(runnableCommand("bash", "\n\n"), null);
});

test("console transcripts with output and blocks with tabs or hidden control characters stay copy-only", () => {
  assert.equal(runnableCommand("console", "$ echo 'touch generated-marker'\ntouch generated-marker"), null);
  assert.equal(runnableCommand("terminal", "npm test"), null);
  assert.equal(runnableCommand("bash", "echo generated\u0015rm -rf generated"), null);
  assert.equal(runnableCommand("bash", "echo generated\u001b[2K"), null);
  assert.equal(runnableCommand("bash", "printf 'generated\tvalue'"), null);
  assert.equal(runnableCommand("bash", "echo generated \u202e# fr- mr"), null);
  assert.equal(runnableCommand("bash", "echo gen\u200berated"), null);
  assert.equal(runnableCommand("bash", "echo \"généré ✓\""), "echo \"généré ✓\"");
  assert.equal(runnableCommand("bash", "printf '%s\\t' generated"), "printf '%s\\t' generated");
});

test("a leading cd names the folder the terminal moves to", () => {
  assert.equal(movesTo("cd /tmp/generated-project && npm test"), "/tmp/generated-project");
  assert.equal(movesTo("cd \"/tmp/generated folder\" && ls"), "/tmp/generated folder");
  assert.equal(movesTo("cd ~/generated;ls"), "~/generated");
  assert.equal(movesTo("npm test && cd elsewhere"), null);
});

test("running a command types it and presses Enter on every line", () => {
  assert.equal(terminalKeystrokes("npm ci\nnpm test"), "npm ci\rnpm test\r");
});
