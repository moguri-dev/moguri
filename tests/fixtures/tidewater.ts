/** An invented tide-timetable service, scripted so website captures show a believable session. */
const SOURCE = `import { stations } from "./stations.ts";

export interface Tide { time: string; height: number; kind: "high" | "low" }

const HOUR = 3_600_000;

/** Tide tables are published in UTC. Visitors read them in the station's own time. */
export function localTime(utc: string, offsetHours: number): string {
  const shifted = new Date(Date.parse(utc) + offsetHours * HOUR);
  return shifted.toISOString().slice(11, 16);
}

export function timetable(stationId: string, tides: Tide[]): Tide[] {
  const station = stations[stationId];
  if (!station) throw new Error(\`Unknown station: \${stationId}\`);
  return tides.map((tide) => ({ ...tide, time: localTime(tide.time, station.offsetHours) }));
}
`;
export const tidewaterFiles: Record<string, string> = {
  "package.json": `${JSON.stringify({ name: "tidewater", version: "2.3.1", type: "module", scripts: { test: "node --test" } }, null, 2)}\n`,
  "README.md": "# Tidewater\n\nTide tables for small harbours.\n",
  "src/tides.ts": SOURCE,
  "src/stations.ts": `export interface Station { name: string; offsetHours: number; timeZone: string }

export const stations: Record<string, Station> = {
  "north-quay": { name: "North Quay", offsetHours: 0, timeZone: "Europe/Lisbon" },
  "gull-point": { name: "Gull Point", offsetHours: 1, timeZone: "Europe/Madrid" },
};
`,
  "test/tides.test.ts": `import assert from "node:assert/strict";
import test from "node:test";
import { timetable } from "../src/tides.ts";

test("winter times use the station's time", () => {
  const [tide] = timetable("gull-point", [{ time: "2026-01-12T05:40:00Z", height: 3.1, kind: "high" }]);
  assert.equal(tide?.time, "06:40");
});
`,
};

const FIXED = [
  { oldText: "const HOUR = 3_600_000;\n\n", newText: "" },
  { oldText: "export function localTime(utc: string, offsetHours: number): string {\n  const shifted = new Date(Date.parse(utc) + offsetHours * HOUR);\n  return shifted.toISOString().slice(11, 16);\n}",
    newText: "export function localTime(utc: string, timeZone: string): string {\n  return new Intl.DateTimeFormat(\"en-GB\", { timeZone, hour: \"2-digit\", minute: \"2-digit\" }).format(new Date(utc));\n}" },
  { oldText: "localTime(tide.time, station.offsetHours)", newText: "localTime(tide.time, station.timeZone)" },
];

interface Message { role?: string; content?: unknown }
const text = (message?: Message) => typeof message?.content === "string" ? message.content : JSON.stringify(message?.content ?? "");

/** The pause gives each turn a measurable duration. */
export const tidewaterReply = (request: Record<string, unknown>) => ({ ...script(request), delayMs: 400 });

function script(request: Record<string, unknown>): { text?: string; tool?: { name: string; args: Record<string, unknown> } } {
  const messages = Array.isArray(request.messages) ? request.messages as Message[] : [];
  const last = messages.findLastIndex((message) => message.role === "user");
  const prompt = text(messages[last]), results = messages.slice(last + 1).filter((message) => message.role === "tool");
  if (prompt.includes("Tide times are an hour off")) {
    if (results.length === 0) return { tool: { name: "search_files", args: { pattern: "offsetHours", glob: "src/**" } } };
    if (results.length === 1) return { tool: { name: "read_file", args: { path: "src/tides.ts" } } };
    if (results.length === 2) {
      const digest = /"digest":\s*"([a-f0-9]{64})"/.exec(text(results[1]))?.[1];
      if (!digest) throw new Error(`The invented project's file came back without a digest: ${text(results[1]).slice(0, 300)}`);
      return { tool: { name: "edit_file", args: { path: "src/tides.ts", expectedDigest: digest, edits: FIXED } } };
    }
    if (results.length === 3) return { text: "", tool: { name: "run_command", args: { command: "npm test", timeoutMs: 60_000 } } };
    return { text: ["Fixed. Every station stored a fixed number of hours from UTC, so times were wrong for the part of the year the clocks are forward.", "",
      "- `localTime` now takes the station's time zone and lets `Intl.DateTimeFormat` apply the right offset for each date.", "- `timetable` passes `station.timeZone`. Nothing reads `offsetHours` any more, so it can go in a later change.", "",
      "```ts", "new Intl.DateTimeFormat(\"en-GB\", { timeZone, hour: \"2-digit\", minute: \"2-digit\" })", "```", "", "The winter test still passes. I would add one for July before you merge."].join("\n") };
  }
  if (prompt.includes("Station lookups are slow")) {
    return results.length ? { text: "Added an in-memory cache with a ten minute limit." } :
      { tool: { name: "ask_user", args: { question: "How fresh do station details need to be?", choices: ["Ten minutes is fine", "Always current"], allowFreeform: true } } };
  }
  if (prompt.includes("nearby")) return { text: "Added `GET /stations/nearby`. It sorts by distance and returns at most 20 stations." };
  if (prompt.includes("release notes")) return { text: "Here is a draft for 2.4:\n\n- Find stations near a point\n- Tide heights in metres or feet\n- Faster first load on slow connections" };
  return { text: "Done." };
}

/** The invented station page a visitor would see, used as the image to mark up. */
export const TIDEWATER_PAGE = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="760" font-family="Helvetica, Arial, sans-serif">
<rect width="1200" height="760" fill="#f3f7f8"/><rect width="1200" height="84" fill="#12404a"/><text x="48" y="54" font-size="30" font-weight="700" fill="#fff">Tidewater</text>
<text x="48" y="158" font-size="44" font-weight="700" fill="#12303a">Gull Point</text><text x="48" y="198" font-size="22" fill="#54717a">Saturday 4 July, local time</text>
${[["High", "05:40", "3.1 m"], ["Low", "11:52", "0.6 m"], ["High", "18:04", "3.3 m"]].map(([kind, time, height], index) => `<g transform="translate(48 ${236 + index * 104})"><rect width="560" height="88" rx="12" fill="#fff" stroke="#cfdde0"/><text x="28" y="55" font-size="26" fill="#54717a">${kind}</text><text x="170" y="57" font-size="34" font-weight="700" fill="#12303a">${time}</text><text x="430" y="55" font-size="26" fill="#12303a">${height}</text></g>`).join("")}
<path d="M660 440 C 720 250 780 250 840 440 S 960 630 1020 440 S 1120 260 1150 340" fill="none" stroke="#1f8a9c" stroke-width="8"/><rect x="650" y="236" width="510" height="400" rx="12" fill="none" stroke="#cfdde0"/></svg>`;
