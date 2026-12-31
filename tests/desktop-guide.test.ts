import assert from "node:assert/strict";
import test from "node:test";
import type { Session, Snapshot } from "@moguri-dev/sdk";
import { GUIDE_LEVELS, HINT_INTERVAL_MS, nextHint, parseGuide, readGuide, saveGuide, taskDone, taskResults, tourIndex, tourMoment, tourProject, tourSteps, type GuideState } from "../apps/desktop/src/guide.ts";
import { placeCard } from "../apps/desktop/src/GuideTour.tsx";

const memory = () => { const values = new Map<string, string>(); return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } }; };
const chat = (values: Partial<Session> = {}) => ({ id: "generated-chat", projectId: null, kind: "agent", status: "idle", messages: [], turnId: null, pendingApproval: null, ...values }) as unknown as Session;
const sent = [{ role: "user" }] as unknown as Session["messages"];
const workspace = (values: { sessions?: Session[]; projects?: number; status?: string; models?: { id?: string; synthetic?: boolean }[] } = {}) => ({
  sessions: values.sessions ?? [], projects: Array.from({ length: values.projects ?? 0 }, (_, index) => ({ id: `generated-project-${index}`, name: `Generated project ${index}` })),
  provider: { status: values.status ?? "disconnected", models: values.models ?? [] },
}) as unknown as Snapshot;
const guide = (values: Partial<GuideState> = {}): GuideState => ({ level: "cli", tour: { status: "finished", step: "end" }, hints: true, seen: [], lastHintAt: 0, ...values });
const keys = { commands: "Cmd+K", hold: "Cmd+Enter" }, NOW = 1_800_000_000_000;
const hint = (values: { snapshot?: Snapshot; session?: Session; guide?: Partial<GuideState> } = {}, now = NOW) =>
  nextHint({ snapshot: values.snapshot ?? workspace(), session: values.session, guide: guide(values.guide), keys }, now);

test("every level ends with the same tasks, names Ask Moguri and has its own steps", () => {
  const ending = ["do-provider", "do-chat", "do-project", "do-project-chat", "end"];
  for (const { id } of GUIDE_LEVELS) {
    const steps = tourSteps(id), ids = steps.map((step) => step.id);
    assert.equal(new Set(ids).size, ids.length, `${id} repeats a step`);
    assert.deepEqual(ids.slice(-5), ending);
    assert.deepEqual(steps.flatMap((step) => step.task ?? []), ["provider", "chat", "project", "project-chat"]);
    assert.ok(ids.includes("ask"));
    for (const step of steps) assert.doesNotMatch(`${step.title} ${step.body} ${step.known ?? ""}`, /\u2014/);
  }
  assert.ok(tourSteps("ide").length < tourSteps("cli").length, "the first level stays the shortest");
  assert.ok(tourSteps("cli").filter((step) => !step.task && step.id !== "end").every((step) => step.known), "each step for terminal users names what they know");
  assert.equal(tourSteps("desktop").some((step) => step.known), false);
});

test("a task is done only by the workspace's real state", () => {
  assert.equal(taskDone("provider", workspace({ status: "connected", models: [{ synthetic: true }] })), false);
  assert.equal(taskDone("provider", workspace({ status: "connecting", models: [{}] })), false);
  assert.equal(taskDone("provider", workspace({ status: "connected", models: [{}] })), true);
  assert.equal(taskDone("chat", workspace({ sessions: [chat()] })), false, "an empty chat is not started");
  assert.equal(taskDone("chat", workspace({ sessions: [chat({ messages: sent, kind: "side" }), chat({ messages: sent, status: "archived" }), chat({ messages: sent, projectId: "generated-project-0" })] })), false);
  assert.equal(taskDone("chat", workspace({ sessions: [chat({ messages: sent })] })), true);
  assert.equal(taskDone("project", workspace()), false);
  assert.equal(taskDone("project", workspace({ projects: 1 })), true);
  assert.equal(taskDone("project-chat", workspace({ projects: 1, sessions: [chat({ messages: sent })] })), false);
  assert.equal(taskDone("project-chat", workspace({ projects: 1, sessions: [chat({ turnId: "generated-turn", projectId: "generated-project-0" })] })), true);
});

test("each result counts once, so repeating a task is noticed", () => {
  const first = chat({ id: "generated-first", messages: sent }), second = chat({ id: "generated-second", messages: sent });
  assert.deepEqual(taskResults("chat", workspace({ sessions: [first] })), ["generated-first"]);
  assert.deepEqual(taskResults("chat", workspace({ sessions: [first, second] })), ["generated-first", "generated-second"]);
  assert.deepEqual(taskResults("project", workspace({ projects: 2 })), ["generated-project-0", "generated-project-1"]);
});

test("a chat task goes from opening the chat to choosing a model to sending a prepared prompt", () => {
  const step = tourSteps("ide").find((entry) => entry.id === "do-chat")!, controls = { modelId: "generated-model" } as Session["controls"];
  const ready = workspace({ models: [{ id: "generated-model" }] });
  assert.deepEqual(tourMoment(step, ready, undefined), { title: step.title, body: step.body, target: step.target });
  const send = tourMoment(step, ready, chat({ controls }));
  assert.equal(send.draft, "What can Moguri do?");
  assert.match(send.target[0]!, /composer-send/);
  assert.match(tourMoment(step, workspace(), chat({ controls })).title, /model/i);
  const kupo = { modelId: "kupo" } as Session["controls"], routed = { id: "kupo", synthetic: true };
  assert.match(tourMoment(step, workspace({ models: [routed] }), chat({ controls: kupo })).title, /model/i, "Kupo alone has nothing to pick from");
  assert.equal(tourMoment(step, workspace({ models: [routed, { id: "generated-model" }] }), chat({ controls: kupo })).title, send.title);
  assert.equal(tourMoment(step, ready, chat({ controls, projectId: "generated-project-0" })).draft, undefined, "a project chat is not a free chat");
  assert.equal(tourMoment(step, ready, chat({ controls, messages: sent })).draft, undefined, "a started chat keeps its message box");
});

test("the project step points at the project added during the tour and its +", () => {
  const step = tourSteps("ide").find((entry) => entry.id === "do-project-chat")!, snapshot = workspace({ projects: 3 });
  assert.equal(tourProject(snapshot, "generated-project-1")?.id, "generated-project-1");
  assert.equal(tourProject(snapshot, "a-removed-project")?.id, "generated-project-2");
  const moment = tourMoment(step, snapshot, undefined, "generated-project-1");
  assert.match(moment.target[0]!, /generated-project-1/);
  assert.match(moment.button!, /generated-project-1.*project-new-session/);
  assert.equal(tourMoment(step, workspace(), undefined).button, undefined);
});

test("progress is kept per profile, and damaged data starts fresh", () => {
  const storage = memory();
  saveGuide("generated-a", { level: "desktop", tour: { status: "left", step: "model" } }, storage);
  saveGuide("generated-a", { hints: false }, storage);
  saveGuide("generated-c", { tour: { status: "active", step: "do-project-chat", projectId: "generated-project-0" } }, storage);
  assert.equal(readGuide("generated-c", storage).tour?.projectId, "generated-project-0");
  assert.deepEqual(readGuide("generated-a", storage), { level: "desktop", tour: { status: "left", step: "model" }, hints: false, seen: [], lastHintAt: 0 });
  assert.equal(readGuide("generated-b", storage).level, null);
  for (const raw of [null, "", "{", "7", '{"level":"expert","tour":{"status":"paused","step":1},"seen":[3],"lastHintAt":"soon"}'])
    assert.deepEqual(parseGuide(raw), { level: null, tour: null, hints: true, seen: [], lastHintAt: 0 }, String(raw));
  assert.equal(tourIndex(tourSteps("cli"), "model"), 2);
  assert.equal(tourIndex(tourSteps("cli"), "a-removed-step"), 0);
});

test("hints fit the moment, show once, keep their distance and can be turned off", () => {
  assert.equal(hint()?.id, "ask");
  assert.equal(hint({ session: chat({ status: "failed" }) })?.id, "failed");
  assert.equal(hint({ session: chat({ turnId: "generated-turn" }) })?.id, "hold");
  assert.match(hint({ session: chat({ turnId: "generated-turn" }) })!.text, /Cmd\+Enter/);
  assert.equal(hint({ guide: { tour: { status: "left", step: "model" } } })?.id, "resume-tour");
  assert.equal(hint({ guide: { tour: null } })?.id, "take-tour");
  assert.equal(hint({ guide: { seen: ["ask"] } }), null, "a quiet workspace has nothing more to say");
  assert.equal(hint({ guide: { seen: ["ask"] }, snapshot: workspace({ sessions: [chat(), chat()] }) })?.id, "commands");
  assert.equal(hint({ guide: { hints: false } }), null);
  assert.equal(hint({ guide: { tour: { status: "active", step: "model" } } }), null);
  assert.equal(hint({ guide: { lastHintAt: NOW - HINT_INTERVAL_MS + 1 } }), null);
  assert.equal(hint({ guide: { lastHintAt: NOW - HINT_INTERVAL_MS } })?.id, "ask");
  assert.equal(hint({ guide: { lastHintAt: NOW + 86_400_000 } })?.id, "ask", "a clock set back does not silence hints");
});

test("the card stays on screen and off its target", () => {
  const card = { width: 340, height: 240 }, view = { width: 1200, height: 800 };
  const targets = [null, { top: 100, left: 0, width: 232, height: 600 }, { top: 60, left: 1156, width: 44, height: 700 }, { top: 650, left: 260, width: 880, height: 120 }, { top: 20, left: 100, width: 1000, height: 60 }, { top: 0, left: 0, width: 1200, height: 800 }];
  for (const target of targets) {
    const { top, left } = placeCard(target, card, view);
    assert.ok(top >= 12 && left >= 12 && top + card.height <= view.height - 12 && left + card.width <= view.width - 12, JSON.stringify(target));
    if (target && target.height < 800) assert.ok(left >= target.left + target.width || left + card.width <= target.left || top >= target.top + target.height || top + card.height <= target.top, JSON.stringify(target));
  }
});
