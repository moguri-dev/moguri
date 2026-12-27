import assert from "node:assert/strict";
import test from "node:test";
import { onlyVersionDiffers, passedRun, releaseTestedBy } from "../scripts/passed-run.mjs";

const now = Date.parse("2030-01-02T12:00:00Z");
const passed = { conclusion: "success", event: "push", head_branch: "feat/generated", updated_at: "2030-01-02T10:00:00Z", html_url: "https://example.test/run" };

/** A generated repository: the tree of each commit, the PR head of each merge and the runs of each head. */
function api({ trees, pulls = {}, runs = {} }: { trees: Record<string, string>; pulls?: Record<string, string[]>; runs?: Record<string, object[]> }) {
  const requests: string[] = [];
  return { requests, read: async (path: string) => {
    requests.push(path);
    const commit = path.match(/^git\/commits\/(\w+)$/)?.[1], merge = path.match(/^commits\/(\w+)\/pulls$/)?.[1];
    if (commit) return { tree: { sha: trees[commit] } };
    if (merge) return (pulls[merge] ?? []).map((sha) => ({ head: { sha } }));
    const head = path.match(/^actions\/workflows\/[\w.]+\/runs\?head_sha=(\w+)&/)?.[1];
    if (head) return { workflow_runs: runs[head] ?? [] };
    throw new Error(`Unexpected request ${path}`);
  } };
}

const files = (version: string, dependency = "1.0.0") => ({
  manifest: JSON.stringify({ name: "generated", version, dependencies: { generated: dependency } }),
  lock: JSON.stringify({ version, packages: { "": { version, dependencies: { generated: dependency } }, "node_modules/generated": { version: dependency } } }),
});

test("a merge reuses the branch run that passed on exactly its files", async () => {
  const github = api({ trees: { merge: "same", head: "same" }, pulls: { merge: ["head"] }, runs: { head: [passed] } });
  assert.equal(await passedRun("merge", "linux.yml", { api: github.read, now }), passed.html_url);
  assert.ok(github.requests.some((path) => path.startsWith("actions/workflows/linux.yml/runs")), "The run must belong to the asked workflow.");
});

test("a merge is tested again when the files differ or no recent branch run passed", async () => {
  const cases: Array<[string, Parameters<typeof api>[0]]> = [
    ["other files", { trees: { merge: "new", head: "old" }, pulls: { merge: ["head"] }, runs: { head: [passed] } }],
    ["no pull request", { trees: { merge: "same" } }],
    ["no run", { trees: { merge: "same", head: "same" }, pulls: { merge: ["head"] } }],
    ...([["a run on main", { head_branch: "main" }], ["an old run", { updated_at: "2030-01-01T11:00:00Z" }], ["a failed run", { conclusion: "failure" }],
      ["another trigger", { event: "workflow_dispatch" }]] as const).map(([name, change]): [string, Parameters<typeof api>[0]] =>
      [name, { trees: { merge: "same", head: "same" }, pulls: { merge: ["head"] }, runs: { head: [{ ...passed, ...change }] } }]),
  ];
  for (const [name, state] of cases) assert.equal(await passedRun("merge", "ci.yml", { api: api(state).read, now }), null, name);
});

test("only this package's own version may differ", () => {
  assert.equal(onlyVersionDiffers(files("1.0.0"), files("1.0.1")), true);
  assert.equal(onlyVersionDiffers(files("1.0.0"), files("1.0.1", "1.0.1")), false);
});

test("a release is covered by the run of its parent only when it raises nothing but the version", async () => {
  const state = { trees: { release: "bumped", parent: "same", head: "same" }, pulls: { parent: ["head"] }, runs: { head: [passed] } };
  const git = (changed: string[], after: ReturnType<typeof files>) => (args: string[]) => {
    if (args[0] === "rev-parse") return "parent\n";
    if (args[0] === "diff") return `${changed.join("\n")}\n`;
    const source = args[1]!.startsWith("parent:") ? files("1.0.0") : after;
    return args[1]!.endsWith(":package.json") ? source.manifest : source.lock;
  };
  const bump = ["package-lock.json", "package.json"];
  const tested = (changed: string[], after: ReturnType<typeof files>, runs: Record<string, object[]> = state.runs) =>
    releaseTestedBy("release", { api: api({ ...state, runs }).read, git: git(changed, after), now });
  assert.equal(await tested(bump, files("1.0.1")), passed.html_url);
  assert.equal(await tested(bump, files("1.0.1", "1.0.1")), null, "a changed dependency");
  assert.equal(await tested([...bump, "src/generated.ts"], files("1.0.1")), null, "a changed source file");
  assert.equal(await tested(bump, files("1.0.1"), {}), null, "an untested parent");
});

test("a merge that ships its own version is covered by its own branch run", async () => {
  const github = api({ trees: { release: "same", head: "same" }, pulls: { release: ["head"] }, runs: { head: [passed] } });
  assert.equal(await releaseTestedBy("release", { api: github.read, git: () => { throw new Error("Git is not needed."); }, now }), passed.html_url);
});
