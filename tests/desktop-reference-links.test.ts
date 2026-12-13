import assert from "node:assert/strict";
import test from "node:test";
import { referenceMatches, remarkReferenceLinks } from "../apps/desktop/src/reference-links.ts";

const links = (text: string, repository: string | null = "generated/project") => referenceMatches(text, repository).map((match) => [text.slice(match.index, match.index + match.length), match.url]);

test("pull requests, issues, commits and CI runs mentioned in chat link to GitHub in the chat's repository", () => {
  assert.deepEqual(links("Opened PR #12 and fixed issue 7; see #3."), [
    ["PR #12", "https://github.com/generated/project/issues/12"], ["issue 7", "https://github.com/generated/project/issues/7"], ["#3", "https://github.com/generated/project/issues/3"]]);
  assert.deepEqual(links("Pushed 1a2b3c4 (full 1a2b3c4d5e6f7a8b9c0d1a2b3c4d5e6f7a8b9c0d)."), [
    ["1a2b3c4", "https://github.com/generated/project/commit/1a2b3c4"],
    ["1a2b3c4d5e6f7a8b9c0d1a2b3c4d5e6f7a8b9c0d", "https://github.com/generated/project/commit/1a2b3c4d5e6f7a8b9c0d1a2b3c4d5e6f7a8b9c0d"]]);
  assert.deepEqual(links("CI run 49058666161 failed, run 49058666161, job 987654321 has the log."), [
    ["CI run 49058666161", "https://github.com/generated/project/actions/runs/49058666161"],
    ["run 49058666161, job 987654321", "https://github.com/generated/project/actions/runs/49058666161/job/987654321"]]);
  assert.deepEqual(links("Tracked in other/place#44."), [["other/place#44", "https://github.com/other/place/issues/44"]]);
});

test("only a fully qualified reference links without a known repository, and look-alikes never link", () => {
  assert.deepEqual(links("PR #12, 1a2b3c4 and other/place#44", null), [["other/place#44", "https://github.com/other/place/issues/44"]]);
  for (const text of ["1234567 items", "color #ffffff", "abcdefg", "feedface", "step#2", "file-1a2b3c4.txt", "https://example.com/#12", "version 1.2.3"]) assert.deepEqual(links(text), [], text);
});

test("the Markdown plugin links plain text and whole inline-code references, and leaves links and code blocks alone", () => {
  const tree = { type: "root", children: [
    { type: "paragraph", children: [{ type: "text", value: "See #12 and " }, { type: "inlineCode", value: "1a2b3c4" }, { type: "inlineCode", value: "git show 1a2b3c4" },
      { type: "link", url: "https://example.com", children: [{ type: "text", value: "#13" }] }] },
    { type: "code", value: "#14 1a2b3c4" },
  ] };
  remarkReferenceLinks({ repository: "generated/project" })(tree);
  const paragraph = tree.children[0]!.children as { type: string; url?: string; value?: string; children?: { value?: string }[] }[];
  assert.deepEqual(paragraph.map((node) => [node.type, node.url ?? node.value]), [["text", "See "], ["link", "https://github.com/generated/project/issues/12"], ["text", " and "],
    ["link", "https://github.com/generated/project/commit/1a2b3c4"], ["inlineCode", "git show 1a2b3c4"], ["link", "https://example.com"]]);
  assert.deepEqual(tree.children[1], { type: "code", value: "#14 1a2b3c4" });
});
