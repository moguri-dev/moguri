// A generated Claude Code stand-in whose version, model list and updater a test changes through `claude-state.json` beside this
// file: { version, models, list: "error", agents: "fail", update: { code, output, delayMs, set },
// auth: "none", login: { code, delayMs, set }, turnError }. It contacts nobody.
const { appendFileSync, readFileSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const { createInterface } = require("node:readline");

const args = process.argv.slice(2), file = join(__dirname, "claude-state.json"), state = JSON.parse(readFileSync(file, "utf8"));
const option = (name) => args.includes(name) ? args[args.indexOf(name) + 1] : args.find((arg) => arg.startsWith(`${name}=`))?.slice(name.length + 1);
const write = (value) => process.stdout.write(`${JSON.stringify(value)}\n`);
const log = (value) => appendFileSync(join(__dirname, "claude.log"), `${JSON.stringify(value)}\n`);

if (args[0] === "--version") process.stdout.write(`${state.version} (Claude Code)\n`);
else if (args[0] === "auth" && args[1] === "login") {
  log({ login: true });
  const { code = 0, delayMs = 0, set = {} } = state.login ?? {};
  setTimeout(() => { writeFileSync(file, JSON.stringify({ ...state, ...set })); process.exit(code); }, delayMs);
} else if (args[0] === "auth" && state.auth === "none") { write({ loggedIn: false, authMethod: "none" }); process.exitCode = 1; }
else if (args[0] === "auth") write({ loggedIn: true, authMethod: "claude.ai", subscriptionType: "max" });
else if (args[0] === "agents") { if (state.agents === "fail") process.exitCode = 1; else write([]); }
else if (args[0] === "update") {
  log({ update: true });
  const { code = 0, output = "", delayMs = 0, set = {} } = state.update ?? {};
  setTimeout(() => {
    if (output) process.stderr.write(`${output}\n`);
    writeFileSync(file, JSON.stringify({ ...state, ...set }));
    process.exitCode = code;
  }, delayMs);
} else if (args[0] === "-p") {
  process.stdin.resume().on("end", () => write({ type: "result", subtype: "success", is_error: false, result: JSON.stringify({ title: "Generated title" }), usage: {}, total_cost_usd: 0 }));
} else {
  const model = option("--model") ?? "sonnet", session_id = option("--resume") ?? option("--session-id"), base = { session_id, parent_tool_use_id: null };
  createInterface({ input: process.stdin }).on("line", (line) => {
    const message = JSON.parse(line);
    if (message.type === "control_request") {
      const failed = state.list === "error" && message.request.subtype === "initialize" && args.includes("--no-session-persistence");
      write({ type: "control_response", response: failed ? { subtype: "error", request_id: message.request_id, error: "generated list failure" } :
        { subtype: "success", request_id: message.request_id, response: { commands: [], models: state.models, account: {} } } });
    } else if (message.type === "user") {
      log({ model });
      write({ type: "system", subtype: "init", session_id, model, cwd: process.cwd(), tools: [], permissionMode: "default" });
      if (state.turnError) { write({ type: "result", subtype: "success", is_error: true, result: state.turnError, session_id, duration_ms: 1, duration_api_ms: 1, num_turns: 1, total_cost_usd: 0, usage: {}, modelUsage: {}, errors: [], permission_denials: [] }); return; }
      write({ type: "assistant", ...base, message: { id: "msg_generated", model, role: "assistant", content: [{ type: "text", text: `Generated reply from ${model}.` }], usage: { input_tokens: 1, output_tokens: 1 } } });
      write({ type: "result", subtype: "success", is_error: false, session_id, duration_ms: 1, duration_api_ms: 1, num_turns: 1, total_cost_usd: 0, usage: {}, modelUsage: {}, errors: [], permission_denials: [] });
    }
  });
}
