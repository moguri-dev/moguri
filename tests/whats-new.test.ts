import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { changeSummary, compareVersions, parseReleaseNotes, readPreviousVersion, readSeenVersion, savePreviousVersion, saveSeenVersion, whatsNewDue } from "../apps/desktop/src/whats-new.ts";
import { readReleaseNotes, readReleaseRange, releasesBetween } from "../apps/desktop/src/release-notes.ts";
import { ReleaseChanges } from "../apps/desktop/src/WhatsNew.tsx";

const BODY = `Moguri 9.8.7. Pick the download for your system:

| System | Download |
| --- | --- |
| Generated system | [Generated.dmg](https://example.invalid/Generated.dmg) |

## What's Changed
* Add a generated starred group by @generated-author in https://github.com/moguri-dev/moguri/pull/901
* Fix the generated artifacts race by @generated-author in https://github.com/moguri-dev/moguri/pull/902
* fix(composer): keep the generated draft by @generated-bot[bot] in https://github.com/moguri-dev/moguri/pull/903
* feat: generated limit reset choice by @generated-author in https://github.com/moguri-dev/moguri/pull/904
* release: 9.8.7 by @github-actions[bot] in https://github.com/moguri-dev/moguri/pull/905
* A generated change without a link

## New Contributors
* @generated-author made their first contribution in https://github.com/moguri-dev/moguri/pull/901

**Full Changelog**: https://github.com/moguri-dev/moguri/compare/v9.8.6...v9.8.7

## Install

* Not a change: generated install step
`;

test("release notes split into what is new and what is fixed, without authors, release commits or other sections", () => {
  assert.deepEqual(parseReleaseNotes(BODY), {
    added: [{ text: "Add a generated starred group", url: "https://github.com/moguri-dev/moguri/pull/901" }, { text: "Generated limit reset choice", url: "https://github.com/moguri-dev/moguri/pull/904" },
      { text: "A generated change without a link", url: null }],
    fixed: [{ text: "Fix the generated artifacts race", url: "https://github.com/moguri-dev/moguri/pull/902" }, { text: "Keep the generated draft", url: "https://github.com/moguri-dev/moguri/pull/903" }],
  });
  assert.deepEqual(parseReleaseNotes("Generated notes without a change list.\n\n## Install\n* Generated step"), { added: [], fixed: [] });
  assert.deepEqual(parseReleaseNotes("## What's Changed\r\n- Fixes a generated crash by @generated-author in https://example.invalid/not-github\r\n"), { added: [], fixed: [{ text: "Fixes a generated crash", url: null }] },
    "only links to GitHub are kept");
});

test("what's new shows once after an update to a newer version, never on first run or after a downgrade", () => {
  assert.equal(whatsNewDue(null, "9.8.7"), false, "first run records the version without a prompt");
  assert.equal(whatsNewDue("9.8.6", "9.8.7"), true);
  assert.equal(whatsNewDue("9.8.7", "9.8.7"), false);
  assert.equal(whatsNewDue("9.10.0", "9.9.9"), false);
  assert.equal(whatsNewDue("9.9.9", "9.10.0"), true, "versions compare by number, not as text");
  assert.equal(whatsNewDue("generated-garbage", "9.8.7"), false);
  const values = new Map<string, string>(), storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
  assert.equal(readSeenVersion(storage), null);
  saveSeenVersion(storage, "9.8.7");
  assert.equal(readSeenVersion(storage), "9.8.7");
  assert.equal(readSeenVersion({ getItem: () => { throw new Error("Generated storage failure"); } }), null);
  const warn = console.warn; console.warn = () => {};
  try { assert.doesNotThrow(() => saveSeenVersion({ setItem: () => { throw new Error("Generated quota"); } }, "9.8.7")); } finally { console.warn = warn; }
});

test("release notes are fetched once from the release repository, cached, and fail with a plain sentence", async () => {
  const directory = await mkdtemp(join(tmpdir(), "moguri-generated-notes-"));
  try {
    const requests: string[] = [];
    const fetcher = async (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => {
      requests.push(url); assert.equal(init.headers.Accept, "application/vnd.github+json"); assert.ok(init.signal);
      return new Response(JSON.stringify({ tag_name: "v9.8.7", body: BODY }), { status: 200 });
    };
    assert.deepEqual(await readReleaseNotes("9.8.7", { cacheDirectory: directory, fetcher }), { version: "9.8.7", body: BODY });
    assert.deepEqual(requests, ["https://api.github.com/repos/moguri-dev/moguri/releases/tags/v9.8.7"]);
    assert.equal(await readFile(join(directory, "9.8.7.md"), "utf8"), BODY);
    assert.deepEqual(await readReleaseNotes("9.8.7", { cacheDirectory: directory, fetcher: async () => { throw new Error("Generated: must not be called"); } }), { version: "9.8.7", body: BODY }, "the cached copy needs no network");

    const failing = (response: () => Promise<Response>) => readReleaseNotes("9.8.6", { cacheDirectory: directory, fetcher: response });
    await assert.rejects(failing(async () => new Response("Generated not found", { status: 404 })), /^Error: Moguri 9\.8\.6 has no published release notes\.$/);
    await assert.rejects(failing(async () => new Response("Generated outage", { status: 503 })), /^Error: GitHub did not return the release notes \(HTTP 503\)\. Try again later\.$/);
    await assert.rejects(failing(async () => { throw new TypeError("Generated network failure"); }), /^Error: The release notes could not be downloaded\. Check the connection and try again\.$/);
    await assert.rejects(failing(async () => new Response(JSON.stringify({ tag_name: "v1.0.0", body: BODY }), { status: 200 })), /^Error: GitHub returned notes for another release\. Nothing was shown\.$/);
    await assert.rejects(failing(async () => new Response("{not json", { status: 200 })), /^Error: GitHub returned release notes Moguri could not read\.$/);
    await assert.rejects(readReleaseNotes("../9.8.7", { cacheDirectory: directory, fetcher }), /exact released version/);

    // A hidden test window reads a generated file and never the network.
    const generated = join(directory, "generated-notes.md"); await writeFile(generated, "## What's Changed\n* Generated test change\n");
    assert.deepEqual(await readReleaseNotes("9.8.5", { cacheDirectory: directory, fetcher: null, testFile: generated }), { version: "9.8.5", body: "## What's Changed\n* Generated test change\n" });
    await assert.rejects(readReleaseNotes("9.8.4", { cacheDirectory: directory, fetcher: null }), /^Error: Release notes are not downloaded in a hidden test window\.$/);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("the change lists render as two headed lists with links, or say that the notes list no changes", () => {
  const html = renderToStaticMarkup(createElement(ReleaseChanges, { changes: parseReleaseNotes(BODY), open: () => {} }));
  assert.match(html, /<h4>New<\/h4><ul>.*Add a generated starred group.*<\/ul><h4>Fixed<\/h4><ul>.*Fix the generated artifacts race.*<\/ul>/);
  assert.equal((html.match(/<li>/g) ?? []).length, 5);
  assert.match(html, /<button type="button" class="link-button" aria-label="Open the pull request for: Add a generated starred group">#901<\/button>/);
  assert.match(renderToStaticMarkup(createElement(ReleaseChanges, { changes: { added: [], fixed: [] }, open: () => {} })), /These release notes list no separate changes\./);
});

test("the range of releases is everything after the version installed before, newest first", async () => {
  const release = (version: string, extra = {}) => ({ tag_name: `v${version}`, body: `## What's Changed\n* Generated change of ${version}\n`, ...extra });
  const list = [release("9.10.0"), release("9.9.0"), release("9.11.0"), release("9.8.7"), release("9.9.5", { draft: true }), { tag_name: 4 }];
  assert.deepEqual(releasesBetween(list, "9.8.7", "9.10.0").map(({ version }) => version), ["9.10.0", "9.9.0"]);
  assert.equal(compareVersions("9.10.0", "9.9.9")! > 0, true); assert.equal(compareVersions("generated", "9.9.9"), null);
  const answer = (body: unknown, status = 200) => ({ fetcher: async () => new Response(JSON.stringify(body), { status }) });
  const range = await readReleaseRange("9.8.7", "9.10.0", answer(list));
  assert.deepEqual([range.releases.length, range.complete], [2, true]);
  const page = Array.from({ length: 100 }, (_, index) => release(`9.10.${100 - index}`));
  assert.equal((await readReleaseRange("9.8.7", "9.10.100", answer(page))).complete, false, "a full page that never reaches the old version says it is cut");
  await assert.rejects(readReleaseRange("9.10.0", "9.8.7", answer(list)), /the older one first/);
  const error = console.error; console.error = () => {};
  try { await assert.rejects(readReleaseRange("9.8.7", "9.10.0", answer([], 503)), /could not be read from GitHub/); } finally { console.error = error; }
});

test("the banner counts changes, and the previous version survives a failing storage", () => {
  assert.equal(changeSummary([parseReleaseNotes(BODY), { added: [], fixed: [] }]), "3 new and 2 fixed");
  assert.equal(changeSummary([{ added: [], fixed: [{ text: "Generated", url: null }] }]), "1 fixed"); assert.equal(changeSummary([]), null);
  const values = new Map<string, string>(), storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
  assert.equal(readPreviousVersion(storage), null); savePreviousVersion(storage, "9.8.6"); assert.equal(readPreviousVersion(storage), "9.8.6");
  assert.equal(readPreviousVersion({ getItem: () => { throw new Error("Generated storage failure"); } }), null);
});
