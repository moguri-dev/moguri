import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AboutDetails } from "../apps/desktop/src/AboutSettings.tsx";
import { readSnooze, snoozedFor, tomorrowMorning } from "../apps/desktop/src/UpdateReadyPrompt.tsx";

test("About names each component's exact version and full commit, and says when a commit was not recorded", () => {
  const commit = "0123456789abcdef0123456789abcdef01234567";
  const html = renderToStaticMarkup(createElement(AboutDetails, { about: {
    desktop: { name: "Moguri desktop", version: "0.32.1", commit }, tui: { name: "@moguri-dev/tui", version: "0.32.0", commit: null },
    runtimes: { electron: "40.0.0", chrome: "140.0.0.0", node: "26.12.0", platform: "darwin arm64" } } }));
  assert.match(html, /<caption>Installed components<\/caption>/);
  assert.match(html, /<th scope="row">Moguri desktop<\/th><td><code>0\.32\.1<\/code><\/td><td><code title="0123456789abcdef0123456789abcdef01234567">0123456789abcdef0123456789abcdef01234567<\/code>/);
  assert.match(html, /@moguri-dev\/tui<\/th><td><code>0\.32\.0<\/code><\/td><td><span class="fine-print">Not recorded<\/span>/);
  assert.match(html, /@moguri-dev\/sdk/); assert.match(html, /Protocol/); assert.match(html, /darwin arm64/);
});

test("a snooze hides only that version until its time, and tomorrow means 9:00 local time the next day", () => {
  const store = (value: unknown) => ({ getItem: () => JSON.stringify(value) });
  const snooze = readSnooze(store({ version: "0.32.1", until: 2_000 }));
  assert.deepEqual(snooze, { version: "0.32.1", until: 2_000 });
  assert.equal(snoozedFor("0.32.1", 1_000, snooze), true);
  assert.equal(snoozedFor("0.32.1", 2_000, snooze), false, "the prompt comes back when the snooze ends");
  assert.equal(snoozedFor("0.32.2", 1_000, snooze), false, "a newer download is offered again");
  assert.equal(readSnooze(store("garbage")), null);
  assert.equal(readSnooze({ getItem: () => "{" }), null);
  const morning = tomorrowMorning(new Date(2030, 0, 31, 22, 30));
  assert.deepEqual([morning.getMonth(), morning.getDate(), morning.getHours(), morning.getMinutes()], [1, 1, 9, 0]);
});
