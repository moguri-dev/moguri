import assert from "node:assert/strict";
import test from "node:test";
import { decodeFilter, encodeFilter, isEmptyFilter, matchingSavedFilters, withSavedFilter } from "../apps/desktop/src/saved-filters.ts";

const filter = { search: "  generated  parser ", statuses: ["progress" as const, "error" as const], order: "newest" as const };

test("a session filter round-trips through its one-line query", () => {
  const query = encodeFilter(filter);
  assert.equal(query, "generated parser status:error status:progress order:newest");
  assert.deepEqual(decodeFilter(query), { search: "generated parser", statuses: ["error", "progress"], order: "newest" });
  assert.deepEqual(decodeFilter("status:unknown generated order:sideways"), { search: "status:unknown generated order:sideways", statuses: [], order: "default" });
  assert.equal(isEmptyFilter(decodeFilter("  ")), true);
  assert.equal(isEmptyFilter(decodeFilter("order:oldest")), false);
});

test("saving adds a filter, replaces one with the same name and refuses an empty one", () => {
  const first = withSavedFilter([], " Generated   work ", filter, () => "generated-1");
  assert.deepEqual(first, [{ id: "generated-1", name: "Generated work", query: "generated parser status:error status:progress order:newest" }]);
  const replaced = withSavedFilter(first, "generated WORK", { search: "", statuses: ["attention"], order: "default" }, () => "generated-2");
  assert.deepEqual(replaced, [{ id: "generated-1", name: "generated WORK", query: "status:attention" }]);
  assert.throws(() => withSavedFilter(first, "  ", filter), /name/);
  assert.throws(() => withSavedFilter(first, "Generated empty", { search: " ", statuses: [], order: "default" }), /first/);
  const full = Array.from({ length: 100 }, (_, index) => ({ id: `generated-${index}`, name: `Generated ${index}`, query: "generated" }));
  assert.throws(() => withSavedFilter(full, "Generated extra", filter), /up to 100/);
  assert.equal(withSavedFilter(full, "generated 7", filter).length, 100);
});

test("the dropdown narrows saved filters by every typed word, in the name or the query", () => {
  const saved = [{ id: "a", name: "Generated failures", query: "status:error" }, { id: "b", name: "Generated parser work", query: "parser status:progress" }];
  assert.deepEqual(matchingSavedFilters(saved, "").map((entry) => entry.id), ["a", "b"]);
  assert.deepEqual(matchingSavedFilters(saved, "gen error").map((entry) => entry.id), ["a"]);
  assert.deepEqual(matchingSavedFilters(saved, "PARSER").map((entry) => entry.id), ["b"]);
  assert.deepEqual(matchingSavedFilters(saved, "missing"), []);
});
