import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { EXPERIMENTS, isExperimentOn, readExperiments, writeExperiment, type Experiment } from "../apps/desktop/src/experiments.ts";
import { ExperimentalSettings } from "../apps/desktop/src/ExperimentalSettings.tsx";

function memoryStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); }, values };
}
const generated: Experiment[] = [
  { id: "generated-one", title: "Generated experiment one", description: "Turns on the first generated behavior." },
  { id: "generated-two", title: "Generated experiment two", description: "Turns on the second generated behavior." },
];

test("the registry is data: unique lowercase ids, a title and a one-line description each", () => {
  const experiments: readonly Experiment[] = EXPERIMENTS;
  assert.equal(new Set(experiments.map((experiment) => experiment.id)).size, experiments.length);
  for (const experiment of experiments) {
    assert.match(experiment.id, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    assert.ok(experiment.title.trim() && experiment.description.trim() && !experiment.description.includes("\n"), experiment.id);
  }
});

test("an experiment is off until its profile turns it on, and other profiles keep their own switches", () => {
  const storage = memoryStorage();
  assert.deepEqual([...readExperiments("profile-a", storage, generated)], []);
  assert.deepEqual([...writeExperiment("profile-a", "generated-two", true, storage, generated)], ["generated-two"]);
  writeExperiment("profile-a", "generated-one", true, storage, generated);
  assert.equal(storage.values.get("moguri.experiments.profile-a"), '["generated-one","generated-two"]');
  assert.deepEqual([...readExperiments("profile-b", storage, generated)], []);
  assert.deepEqual([...writeExperiment("profile-a", "generated-one", false, storage, generated)], ["generated-two"]);
  assert.throws(() => writeExperiment("profile-a", "not-registered", true, storage, generated), /not a registered experimental feature/);
});

test("stored flags of removed experiments and unreadable data read as off", () => {
  const storage = memoryStorage({ "moguri.experiments.profile-a": '["generated-one","removed-experiment",7]', "moguri.experiments.profile-b": "{not json", "moguri.experiments.profile-c": '{"generated-one":true}' });
  assert.deepEqual([...readExperiments("profile-a", storage, generated)], ["generated-one"]);
  assert.deepEqual([...readExperiments("profile-b", storage, generated)], []);
  assert.deepEqual([...readExperiments("profile-c", storage, generated)], []);
  // The shipped registry decides what the product helper can see: an id that is not registered is never on.
  assert.equal(isExperimentOn("generated-one" as never, "profile-a", storage), false);
});

const section = (experiments: readonly Experiment[], storage = memoryStorage()) => renderToStaticMarkup(createElement(ExperimentalSettings, { profileId: "profile-a", experiments, storage }));
test("the Experimental section warns, lists each experiment as a described switch, and has an empty state", () => {
  const empty = section([]);
  assert.match(empty, /<h2>Experimental features<\/h2>/);
  assert.match(empty, /Experimental features may change, stop working or be removed in any update\./);
  assert.match(empty, /No experimental features are available in this version\. New ones appear here, switched off\./);
  assert.doesNotMatch(empty, /type="checkbox"/);
  const listed = section(generated, memoryStorage({ "moguri.experiments.profile-a": '["generated-two"]' }));
  assert.match(listed, /<ul class="experiment-list" aria-label="Experimental features">/);
  const switches = [...listed.matchAll(/<input[^>]*type="checkbox"[^>]*>/g)].map((match) => match[0]);
  assert.equal(switches.length, 2);
  assert.doesNotMatch(switches[0]!, /checked/); assert.match(switches[1]!, /checked=""/);
  for (const [index, experiment] of generated.entries()) {
    const describedBy = /aria-describedby="([^"]+)"/.exec(switches[index]!)?.[1];
    assert.ok(describedBy && listed.includes(`id="${describedBy}">${experiment.description}</p>`), experiment.id);
    assert.ok(listed.includes(`${experiment.title}</label>`));
  }
  assert.doesNotMatch(listed, /No experimental features are available/);
});
