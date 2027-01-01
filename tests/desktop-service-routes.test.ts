import assert from "node:assert/strict";
import test from "node:test";
import { serviceRoute } from "../apps/desktop/src/service-routes.ts";

test("the window reaches a paired computer only through the routes the service relays", () => {
  assert.equal(serviceRoute("/v1/commands"), "/v1/commands");
  assert.equal(serviceRoute("/v1/hosts/generated-host_1/v1/query"), "/v1/query", "a relayed query keeps the deadline of a query");
  for (const path of ["/v1/hosts/generated/v1/application", "/v1/hosts/generated/v1/voice", "/v1/hosts/generated/v1/lifecycle", "/v1/hosts/a/v1/hosts/b/v1/query",
    "/v1/hosts//v1/query", "/v1/hosts/a%2Fb/v1/query", "/v1/hosts/generated/v1/query/", "/v1/lifecycle", "/v1/pair"]) assert.equal(serviceRoute(path), null, path);
});
