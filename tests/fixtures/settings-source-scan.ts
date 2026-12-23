import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { hostWords } from "../../apps/desktop/src/host-platform.ts";

const SOURCE = resolve("apps/desktop/src");
const listedWords = hostWords("darwin");
/** Settings are listed by their macOS name, so words that follow the host are read as macOS writes them. */
const withHostWords = (text: string) => text.replace(/\{host\.([A-Za-z]+)\}/g, (whole, key: string) => listedWords[key as keyof typeof listedWords] ?? whole);
const CONTROL_TAGS = new Set(["SettingsInput", "SettingsCommitInput", "SettingsTextarea", "PathField", "select", "input", "textarea"]);

interface Component { file: string; body: string }

/** Every capitalized function component in the renderer, with the text from its declaration to the next top-level declaration. */
function componentIndex(): Map<string, Component> {
  const index = new Map<string, Component>();
  for (const file of readdirSync(SOURCE).filter((name) => name.endsWith(".tsx")).sort()) {
    const text = withHostWords(readFileSync(join(SOURCE, file), "utf8"));
    const starts = [...text.matchAll(/^(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s+([A-Za-z0-9_]+)|^(?:export\s+)?const\s+([A-Za-z0-9_]+)\s*=/gm)];
    starts.forEach((match, position) => {
      const name = match[1] ?? match[2]!;
      if (/^[A-Z]/.test(name) && !index.has(name)) index.set(name, { file, body: text.slice(match.index, starts[position + 1]?.index ?? text.length) });
    });
  }
  return index;
}

/** Removes balanced `{...}` JSX expressions, so attribute code with `>` or `<` cannot be mistaken for markup. */
function withoutExpressions(text: string): string {
  let depth = 0, result = "";
  for (const character of text) {
    if (character === "{") depth++;
    else if (character === "}") depth = Math.max(0, depth - 1);
    else if (depth === 0) result += character;
  }
  return result;
}
const cleanName = (text: string) => text.replace(/&amp;/g, "&").replace(/\s+/g, " ").trim().replace(/[:.]+$/, "").trim();

/** Review and consent acknowledgements gate one action; they are not settings and have no address. */
const ACKNOWLEDGEMENT = /^I (?:reviewed|understand|want|trust|agree|allow|checked|got)\b/;
/** Operation consoles inside Settings pages: their fields are one-off action inputs, not saved settings. */
export const OPERATION_CONSOLES = new Set(["GitHubWorkflowPanel", "LinearWorkflowPanel"]);

/** Literal names of the settings controls and group titles written in one piece of JSX source. Names built at run time are skipped. */
export function literalSettingNames(source: string): string[] {
  const names: string[] = [];
  for (const match of source.matchAll(/aria-label="([^"]+)"/g)) {
    const opening = [...source.slice(0, match.index).matchAll(/<([A-Za-z][A-Za-z0-9]*)/g)].at(-1);
    if (opening && CONTROL_TAGS.has(opening[1]!)) names.push(match[1]!);
  }
  for (const match of source.matchAll(/\sariaLabel="([^"]+)"|<ShortcutEditor label="([^"]+)"/g)) names.push(match[1] ?? match[2]!);
  for (const match of source.matchAll(/<label className="(?:check-setting|setting-field|setting-toggle)[^"]*"[^>]*>([\s\S]*?)<\/label>/g)) {
    const inner = match[1]!;
    if (/aria-label=/.test(inner)) continue;
    const text = withoutExpressions(inner).replace(/<(select|small|textarea)\b[\s\S]*?<\/\1>/g, "<x>").split(/<[^>]*>/).map((part) => part.trim()).find((part) => /[A-Za-z]{2}/.test(part));
    if (text && inner.includes("<")) names.push(text);
  }
  for (const match of source.matchAll(/<fieldset[^>]*\saria-label="([^"]+)"/g)) names.push(match[1]!);
  // JSON editors and retention rules are drawn by helpers that take the label as an argument.
  for (const match of source.matchAll(/\b(?:jsonEditor|json)\("[A-Za-z]+", "([^"]+)"/g)) names.push(match[1]!);
  for (const match of source.matchAll(/\bretentionRule\("([^"]+)"[\s\S]*?"([^"]+)", \(/g)) names.push(match[1]!, match[2]!);
  for (const match of source.matchAll(/<(h3|h4|legend)(?:\s[^>]*)?>([^<{]+)<\/\1>/g)) names.push(match[2]!);
  return names.map(cleanName).filter((name) => name && !ACKNOWLEDGEMENT.test(name));
}

/** The source between two markers. A marker that is gone fails, so a rewrite of that part cannot drop its settings unnoticed. */
function between(source: string, from: string, to: string): string {
  const start = source.indexOf(from), end = source.indexOf(to, start);
  if (start < 0 || end < 0) throw new Error(`SettingsPanel.tsx no longer has ${JSON.stringify(start < 0 ? from : to)}. Update the settings source scan.`);
  return source.slice(start, end);
}

/**
 * The settings each Settings section's source declares: the literal names in its `case` of SettingsPanel.tsx and in every
 * component that case renders, followed through the renderer's component files.
 */
export function scanSettingsSource(): Map<string, string[]> {
  const index = componentIndex(), panel = withHostWords(readFileSync(join(SOURCE, "SettingsPanel.tsx"), "utf8"));
  const cases = [...panel.matchAll(/^ {6}case "([A-Za-z]+)": return /gm)];
  const sections = new Map<string, string[]>();
  // Two sections draw settings kept in a constant of SettingsPanel itself. Skills and plugins show the scripts ones too.
  const shared: Record<string, string> = { kupo: between(panel, "const kupoEngineSelect = <>", "\n  const "), scripts: between(panel, "<><h3>Script reviews</h3>", "{pending.map(") };
  cases.forEach((match, position) => {
    const end = cases[position + 1]?.index ?? panel.indexOf("\n    }\n", match.index);
    const names: string[] = [], visited = new Set<string>(["SettingsPanel"]);
    const visit = (source: string) => {
      names.push(...literalSettingNames(source));
      for (const reference of source.matchAll(/(?<![A-Za-z0-9_)\]])<([A-Z][A-Za-z0-9]*)/g)) {
        const name = reference[1]!, component = index.get(name);
        if (!component || visited.has(name) || OPERATION_CONSOLES.has(name)) continue;
        visited.add(name); visit(component.body);
      }
    };
    visit(panel.slice(match.index, end) + (shared[match[1]!] ?? ""));
    sections.set(match[1]!, [...new Set(names)]);
  });
  return sections;
}
