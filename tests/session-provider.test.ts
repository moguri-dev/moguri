import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { providerLogoId, SessionProvider } from "../apps/desktop/src/ProviderLogo.tsx";

type Provider = NonNullable<Parameters<typeof SessionProvider>[0]["provider"]>;
const mark = (provider: Provider | null) => /data-provider-logo="([^"]+)"/.exec(renderToStaticMarkup(createElement(SessionProvider, { provider })))?.[1] ?? null;

test("a Moguri chat on Claude shows no mark, other providers keep theirs", () => {
  const candidates = ["anthropic", "claude-code", "openai", "github-copilot"].flatMap((id) =>
    (["hosted", "agent", "copilot", "local", "remote"] as Provider["scope"][]).map((scope) => ({ id, scope, name: `Generated ${id}` }) as Provider));
  const claude = candidates.filter((provider) => ["anthropic", "claude-code"].includes(providerLogoId(provider) ?? ""));
  assert.deepEqual(new Set(claude.map((provider) => providerLogoId(provider))), new Set(["anthropic", "claude-code"]));
  for (const provider of claude) assert.equal(mark(provider), null, `${provider.id} ${provider.scope}`);
  assert.equal(mark({ id: "openai", scope: "hosted", name: "Generated OpenAI" } as Provider), "openai");
  assert.equal(mark(null), null);
});
