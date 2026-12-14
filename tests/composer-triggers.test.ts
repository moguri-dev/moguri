import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { attachmentTriggers, matchingPersonas, parseAttachmentTrigger, type Persona, type Project } from "@moguri-dev/sdk";
import { attachmentShortcut, attachmentSourceOptions, personaMentionText, PersonaSuggestions } from "../apps/desktop/src/ComposerMentions.tsx";

const persona = (handle: string, overrides: Partial<Persona> = {}) => ({
  version: 1, id: `persona-${handle}`, revision: 1, profileId: "default", handle, name: `Generated ${handle}`, description: `Generated ${handle} helper`,
  instructions: "Generated instructions.", projectId: null, modelId: null, access: "read-only", skills: [], budget: null, timeoutMinutes: 10,
  output: "reply", mention: true, preset: null, status: "enabled", commandId: "command", commandDigest: "digest", createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z", ...overrides,
}) as Persona;
const project = { id: "project-generated", name: "generated-app" } as Project;

test("& opens the project or GitHub file picker and keeps the & form for GitHub references", () => {
  const local = parseAttachmentTrigger("look at &generated-app/src/index.ts")!;
  assert.equal(local.prefix, "&");
  assert.deepEqual(attachmentShortcut(local, [project]), { page: "project", projectId: project.id, path: "src/index.ts", url: "" });
  const remote = parseAttachmentTrigger("&octo-generated/example/README.md")!;
  assert.deepEqual(attachmentShortcut(remote, [project]), { page: "github", projectId: undefined, path: ".", url: "&octo-generated/example/README.md" });
  assert.deepEqual(attachmentShortcut(parseAttachmentTrigger("#137"), [project]), { page: "github", projectId: undefined, path: ".", url: "137" });
  assert.deepEqual(attachmentShortcut(parseAttachmentTrigger(":abc"), [project]), { page: "session", projectId: undefined, path: ".", url: "" });
  assert.deepEqual(attachmentShortcut(null, [project]), { page: "menu", projectId: undefined, path: ".", url: "" });
});

test("@ no longer opens the file picker; it is a persona mention", () => {
  const trigger = parseAttachmentTrigger("ask @generated-app");
  assert.equal(trigger?.prefix, "@");
  assert.equal(parseAttachmentTrigger("ask @generated-app/README.md")?.prefix === "&", false);
  assert.equal(attachmentShortcut(trigger, [project]).page, "menu");
  assert.equal(parseAttachmentTrigger("mail a@b"), null);
});

test("attachment source labels and shortcut keys come from the SDK trigger table", () => {
  const options = attachmentSourceOptions();
  assert.deepEqual(options.map((option) => option.key), ["&", "#", ":", "^", "^"]);
  assert.equal(options[0]!.label, attachmentTriggers["&"]);
  assert.equal(options[1]!.label, attachmentTriggers["#"]);
  assert.equal(options[2]!.label, attachmentTriggers[":"]);
  assert.ok(!options.some((option) => option.key === "@"));
});

test("selecting a persona replaces the trigger token with the handle and a space", () => {
  const text = "please review this @do";
  const trigger = parseAttachmentTrigger(text)!;
  assert.equal(trigger.prefix, "@");
  assert.equal(personaMentionText(text, trigger, "docs"), "please review this @docs ");
  assert.equal(personaMentionText("@", parseAttachmentTrigger("@")!, "docs"), "@docs ");
});

test("persona suggestions list handle, name and description as an accessible listbox", () => {
  const personas = matchingPersonas([persona("docs"), persona("design"), persona("dormant", { status: "disabled" })], "d", null);
  const html = renderToStaticMarkup(createElement(PersonaSuggestions, { personas, selected: 1, id: "generated-list", choose: () => undefined }));
  assert.match(html, /role="listbox"/); assert.match(html, /aria-label="Personas"/);
  assert.equal(html.match(/role="option"/g)?.length, 2);
  assert.match(html, /@design/); assert.match(html, /Generated design/); assert.match(html, /Generated design helper/);
  assert.doesNotMatch(html, /dormant/);
  assert.match(html, /id="generated-list-1"[^>]*aria-selected="true"|aria-selected="true"[^>]*id="generated-list-1"/);
});

test("an empty persona list shows a short hint to add personas", () => {
  const html = renderToStaticMarkup(createElement(PersonaSuggestions, { personas: [], selected: 0, id: "generated-list", choose: () => undefined }));
  assert.doesNotMatch(html, /role="option"/);
  assert.match(html, /\/personas/);
});

test("desktop composer sources never emit @owner/repo/path or label @ as a file trigger", async () => {
  for (const name of ["ContextAttachments.tsx", "ChatComposer.tsx", "ComposerMentions.tsx"]) {
    const source = await readFile(`apps/desktop/src/${name}`, "utf8");
    assert.doesNotMatch(source, /@owner\/repo/, name);
    assert.doesNotMatch(source, /<kbd>@<\/kbd>/, name);
  }
});
