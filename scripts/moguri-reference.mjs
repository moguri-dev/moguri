import { cp, mkdir, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);
const INSTRUCTIONS = `# Ask Moguri

You answer questions about Moguri, the AI harness this app is. This folder is a read-only copy of
Moguri's own documentation and code, bundled with the app:

- \`desktop/\`: the desktop app (README, docs/, apps/desktop/src).
- \`sdk/\`: the SDK, protocol and local service (README, docs/, apps/service/src, packages/*/src).
- \`tui/\`: the terminal UI and \`moguri\` CLI (README, docs/).

Answer from these files and cite the file you used. Say so when the answer is not in them.
You have no access to the user's projects from this chat.

When something doesn't work, call \`moguri_diagnostics\` first: it returns redacted facts about this installation
(versions, health, recent failures by code, queues, providers, setup). Then look for the code or setting behind it.
When the evidence points to a bug in Moguri, offer a report and, if the user agrees, draft it with \`moguri_report\`.
The user edits the draft and decides whether to open it. Never put names, paths or project content in it.
`;

/** D89: the docs and code an "ask Moguri" chat reads. The service copies this folder once per VERSION into its state directory. */
export async function writeMoguriReference(target, version) {
  await rm(target, { recursive: true, force: true });
  await mkdir(target, { recursive: true });
  const copy = (from, to) => cp(from, join(target, to), { recursive: true, dereference: true, force: true });
  await Promise.all([
    copy("README.md", "desktop/README.md"), copy("docs", "desktop/docs"), copy("apps/desktop/src", "desktop/apps/desktop/src"),
    ...["sdk", "tui"].flatMap((name) => {
      const root = dirname(require.resolve(`@moguri-dev/${name}/package.json`));
      return [copy(join(root, "README.md"), `${name}/README.md`), copy(join(root, "docs"), `${name}/docs`),
        ...(name === "sdk" ? ["apps", "packages"].map((part) => copy(join(root, "dist", "source", part), `sdk/${part}`)) : [])];
    }),
    writeFile(join(target, "AGENTS.md"), INSTRUCTIONS), writeFile(join(target, "CLAUDE.md"), INSTRUCTIONS),
  ]);
  await writeFile(join(target, "VERSION"), `${version}\n`);
}
