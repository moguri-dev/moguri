import assert from "node:assert/strict";
import test from "node:test";
import { RecentCache } from "../apps/desktop/src/recent-cache.ts";

test("the cache evicts the least recently used entry beyond its limit", () => {
  const cache = new RecentCache<string>(2);
  cache.set("a", "first"); cache.set("b", "second");
  assert.equal(cache.get("a"), "first");
  cache.set("c", "third");
  assert.equal(cache.get("b"), undefined);
  assert.equal(cache.get("a"), "first");
  assert.equal(cache.get("c"), "third");
  assert.equal(cache.size, 2);
});

test("overwriting and deleting keep the bound and drop stale reads", () => {
  const cache = new RecentCache<number>(2);
  cache.set("a", 1); cache.set("a", 2);
  assert.equal(cache.size, 1);
  assert.equal(cache.get("a"), 2);
  cache.delete("a");
  assert.equal(cache.get("a"), undefined);
});

test("a cache needs a positive integer limit", () => {
  assert.throws(() => new RecentCache(0), RangeError);
  assert.throws(() => new RecentCache(1.5), RangeError);
});
