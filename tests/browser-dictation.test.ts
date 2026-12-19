import assert from "node:assert/strict";
import test from "node:test";
import { SpeechCaptureController, type CaptureLease } from "../apps/desktop/src/dictation.ts";
import { validateSpeechWav } from "@moguri-dev/sdk/testing";

const turns = async (count = 20) => { for (let index = 0; index < count; index++) await Promise.resolve(); };
const pcm = (bytes: Uint8Array) => Array.from(new Int16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 2));

test("audio from the keypress to the release reaches a service that admits the capture only afterwards", async () => {
  const admitted = Promise.withResolvers<CaptureLease>(), frames: { sequence: number; samples: number[] }[] = [];
  let receive: (samples: Float32Array) => void = () => {}, begun = 0, finishedAt = -1, cancelled = 0;
  const controller = new SpeechCaptureController({
    begin: () => { begun++; return admitted.promise; },
    acquire: async (_device, _signal, _failed, received) => {
      receive = received; received(Float32Array.of(0.5, 0.25));
      return { ready: Promise.resolve(), finish: async () => { received(Float32Array.of(-0.5)); return new Float32Array(); }, discard: async () => {} };
    },
    upload: async () => { throw new Error("Streaming never uploads a clip."); },
    append: async (lease, sequence, bytes) => { assert.equal(lease.id, "generated-slow-admission"); frames.push({ sequence, samples: pcm(bytes) }); },
    read: async () => ({ text: "", revision: 0 }),
    finishStream: async (_lease, sequence) => { finishedAt = sequence; return "Generated whole sentence."; },
    cancel: async () => { cancelled++; },
  });
  try {
    await controller.start("generated-device");
    assert.equal(begun, 1); assert.equal(controller.getState().phase, "recording", "captured audio is listening, admitted or not");
    receive(Float32Array.of(0.125));
    const finishing = controller.finish(); await turns();
    assert.equal(frames.length, 0);
    admitted.resolve({ id: "generated-slow-admission", token: "generated-private-lease" });
    await finishing;
    assert.deepEqual(frames, [{ sequence: 1, samples: [16384, 8192] }, { sequence: 2, samples: [4096] }, { sequence: 3, samples: [-16384] }]);
    assert.equal(finishedAt, 3); assert.equal(cancelled, 0); assert.deepEqual(controller.getState(), { phase: "idle", id: null, error: null, cleanupPending: false });
  } finally { controller.dispose(); }
});

test("a refused capture closes the microphone that opened with the keypress, and a known unusable model never opens it", async () => {
  let opened = 0, discarded = 0, usable = true;
  const controller = new SpeechCaptureController({
    usable: () => usable,
    begin: async () => { await turns(); throw new Error("Generated model is missing."); },
    acquire: async () => { opened++; return { ready: new Promise<void>(() => {}), finish: async () => new Float32Array(), discard: async () => { discarded++; } }; },
    upload: async () => {}, cancel: async () => { throw new Error("No lease was admitted."); },
  });
  void controller.start(); await turns(60);
  assert.equal(opened, 1); assert.equal(discarded, 1);
  assert.equal(controller.getState().phase, "failed"); assert.match(controller.getState().error ?? "", /model is missing/);
  usable = false; await controller.start();
  assert.equal(opened, 1); assert.match(controller.getState().error ?? "", /model is missing/);
  controller.dispose();
});

test("a release before any audio settles its lease before the next keypress is admitted, whose microphone still opens at once", async () => {
  const first = Promise.withResolvers<CaptureLease>(), media = Promise.withResolvers<never>(), order: string[] = [];
  let opened = 0;
  const controller = new SpeechCaptureController({
    begin: async () => { order.push("begin"); return order.length === 1 ? first.promise : { id: "generated-second", token: "generated-lease" }; },
    acquire: async (_device, signal) => {
      if (++opened === 1) { signal.addEventListener("abort", () => media.reject(signal.reason), { once: true }); return media.promise; }
      return { ready: Promise.resolve(), finish: async () => new Float32Array(160), discard: async () => {} };
    },
    upload: async () => {}, cancel: async (lease) => { await turns(); order.push(`cancel ${lease.id}`); },
  });
  try {
    const starting = controller.start(); await turns(); await controller.finish(); await starting;
    assert.equal(controller.getState().phase, "idle"); assert.match(controller.getState().error ?? "", /before the microphone was ready/);
    await controller.start();
    assert.equal(opened, 2); assert.equal(controller.getState().phase, "recording");
    first.resolve({ id: "generated-first", token: "generated-lease" });
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.deepEqual(order, ["begin", "cancel generated-first", "begin"]);
    assert.equal(controller.getState().id, "generated-second");
  } finally { controller.dispose(); }
});

test("a late media stream is discarded after release, while its original lease is cancelled once", async () => {
    const media = Promise.withResolvers<{ finish: () => Promise<Float32Array>; discard: () => Promise<void> }>();
    let opened = false, discarded = 0, cancelled = 0, uploaded = 0;
    const controller = new SpeechCaptureController({
      begin: async () => ({ id: "generated-late-stream", token: "generated-lease" }),
      acquire: async () => { opened = true; return media.promise; },
      cancel: async () => { cancelled++; }, upload: async () => { uploaded++; },
    });
    const starting = controller.start("generated-exact-device");
    await Promise.resolve(); assert.equal(opened, true);
    await controller.finish();
    media.resolve({ finish: async () => new Float32Array(16), discard: async () => { discarded++; } });
    await starting;
    assert.equal(discarded, 1); assert.equal(cancelled, 1); assert.equal(uploaded, 0);
});

test("repeated finalization uploads one actual normalized WAV and never sends chat text", async () => {
    let finishes = 0, uploads = 0, cancels = 0, selected = "";
    const controller = new SpeechCaptureController({
      begin: async () => ({ id: "generated-real-clip", token: "generated-original-lease" }),
      acquire: async (device) => {
        selected = device;
        return { finish: async () => { finishes++; return new Float32Array(1600).fill(0.1); }, discard: async () => {} };
      },
      upload: async (lease, bytes) => { assert.equal(lease.id, "generated-real-clip"); assert.equal(validateSpeechWav(bytes).durationMs, 100); uploads++; },
      cancel: async () => { cancels++; },
    });

    await controller.start("generated-exact-device"); assert.equal(controller.getState().phase, "recording");
    await Promise.all([controller.finish(), controller.finish()]);
    assert.equal(selected, "generated-exact-device"); assert.equal(finishes, 1); assert.equal(uploads, 1);
    controller.observe("generated-real-clip", "completed", null);
    assert.equal(controller.getState().phase, "idle"); assert.equal(cancels, 0);
    controller.dispose();
});

test("failed cancellation retains the exact original lease for explicit discard retry and prevents another microphone", async () => {
  let starts = 0, cancellations = 0;
  const controller = new SpeechCaptureController({
    begin: async () => { starts++; return { id: "generated-owned-cleanup", token: "generated-private-cleanup-lease" }; },
    acquire: async () => ({ finish: async () => new Float32Array(160), discard: async () => {} }),
    upload: async () => { throw new Error("Generated cancelled capture must never upload."); },
    cancel: async (lease) => { assert.equal(lease.id, "generated-owned-cleanup"); if (++cancellations === 1) throw new Error("Generated cancellation transport failure"); },
  });
  await controller.start(); await controller.cancel();
  assert.equal(controller.getState().phase, "failed");
  assert.equal(controller.getState().id, "generated-owned-cleanup");
  await assert.rejects(() => controller.start(), /discard|capture/i);
  assert.equal(starts, 1);
  await controller.cancel();
  assert.equal(cancellations, 2); assert.equal(controller.getState().phase, "idle");
  controller.dispose();
});

test("external cancellation is visible rather than silently returning to idle without a transcript", async () => {
  const controller = new SpeechCaptureController({
    begin: async () => ({ id: "generated-external-stop", token: "generated-private-lease" }),
    acquire: async () => ({ finish: async () => new Float32Array(160), discard: async () => {} }),
    upload: async () => {}, cancel: async () => {},
  });
  await controller.start(); await controller.finish();
  controller.observe("generated-external-stop", "cancelled", "Generated original dictation was cancelled.");
  assert.match(controller.getState().error ?? "", /cancelled/i);
  controller.dispose();
});

test("streaming captures deliver partial text while held and finish once even when the job event beats its final reply", async () => {
  let audio: ((samples: Float32Array) => void) | undefined, appends = 0, finishes = 0;
  const partial = Promise.withResolvers<void>(), updates: Array<{ text: string; final: boolean }> = [];
  const controller = new SpeechCaptureController({
    begin: async () => ({ id: "generated-live-capture", token: "generated-live-lease" }),
    acquire: async (_device, _signal, _failed, received) => {
      audio = received;
      return { finish: async () => new Float32Array(), discard: async () => {} };
    },
    upload: async () => { throw new Error("Streaming must not upload another batch WAV."); },
    append: async (_lease, sequence, bytes) => { appends++; assert.equal(sequence, appends); assert.equal(bytes.length, 3200); },
    read: async () => ({ text: appends ? "Generated partial" : "", revision: appends }),
    finishStream: async () => { finishes++; controller.observe("generated-live-capture", "completed", null); return "Generated final."; },
    changed: (_lease, text, final) => { updates.push({ text, final }); if (!final && text) partial.resolve(); },
    cancel: async () => {},
  });
  try {
    await controller.start(); assert.equal(typeof audio, "function");
    audio!(new Float32Array(1600).fill(0.1));
    await partial.promise;
    assert.equal(controller.getState().phase, "recording");
    assert.ok(updates.some((value) => value.text === "Generated partial" && !value.final));
    await Promise.all([controller.finish(), controller.finish()]);
    assert.equal(appends, 1); assert.equal(finishes, 1);
    assert.deepEqual(updates.at(-1), { text: "Generated final.", final: true });
    assert.equal(controller.getState().phase, "idle");
  } finally { controller.dispose(); }
});

test("release flushes an already acquired microphone while readiness acknowledgement is still pending", async () => {
  const ready = Promise.withResolvers<void>(), partial = Promise.withResolvers<void>(), updates: Array<{ text: string; final: boolean }> = [];
  let acquired = false, finishes = 0, cancellations = 0, appended = 0;
  const controller = new SpeechCaptureController({
    begin: async () => ({ id: "generated-opening-pcm", token: "generated-opening-lease" }),
    acquire: async (_device, _signal, _failed, received) => {
      acquired = true; received(new Float32Array(1600).fill(0.1));
      return { ready: ready.promise, finish: async () => { finishes++; ready.resolve(); return new Float32Array(); }, discard: async () => {} };
    },
    upload: async () => { throw new Error("Opening PCM must not become a second batch upload."); },
    append: async () => { appended++; }, read: async () => ({ text: "Generated opening words", revision: 1 }),
    finishStream: async () => "Generated opening words.",
    changed: (_lease, text, final) => { updates.push({ text, final }); if (!final) partial.resolve(); },
    cancel: async () => { cancellations++; },
  });
  try {
    const starting = controller.start("generated-device");
    while (!acquired) await Promise.resolve();
    await Promise.resolve();
    assert.equal(controller.getState().phase, "starting");
    await partial.promise;
    assert.deepEqual(updates.at(-1), { text: "Generated opening words", final: false });
    await controller.finish(); await starting;
    assert.equal(finishes, 1); assert.equal(appended, 1); assert.equal(cancellations, 0);
    assert.deepEqual(updates.at(-1), { text: "Generated opening words.", final: true });
    assert.equal(controller.getState().phase, "idle");
    assert.equal(controller.getState().error, null);
  } finally { ready.resolve(); controller.dispose(); }
});

test("a stale poll rejection cannot cancel the original buffer while its final receipt is pending", async () => {
  const poll = Promise.withResolvers<{ text: string; revision: number }>(), final = Promise.withResolvers<string>();
  const updates: Array<{ text: string; final: boolean }> = [];
  let finishing = false, cancellations = 0;
  const controller = new SpeechCaptureController({
    begin: async () => ({ id: "generated-final-owner", token: "generated-final-lease" }),
    acquire: async () => ({ finish: async () => new Float32Array(), discard: async () => {} }),
    upload: async () => { throw new Error("No replay into a batch upload."); },
    append: async () => {}, read: () => poll.promise,
    finishStream: async () => { finishing = true; return final.promise; },
    changed: (_lease, text, final) => updates.push({ text, final }),
    cancel: async () => { cancellations++; },
  });
  try {
    await controller.start(); const completing = controller.finish();
    while (!finishing) await new Promise((resolve) => setTimeout(resolve, 1));
    poll.reject(new Error("Generated stale capture poll."));
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(controller.getState().phase, "transcribing"); assert.equal(cancellations, 0);
    final.resolve("Generated original final transcript."); await completing;
    assert.deepEqual(updates, [{ text: "Generated original final transcript.", final: true }]);
    assert.equal(controller.getState().phase, "idle");
  } finally { final.resolve("Generated original final transcript."); controller.dispose(); }
});

test("a released shortcut cannot finish or cancel a newer click-owned recording", async () => {
  const shortcut = Symbol("generated-held-shortcut");
  let starts = 0, finishes = 0, uploads = 0, cancellations = 0;
  const controller = new SpeechCaptureController({
    begin: async () => ({ id: `generated-capture-${++starts}`, token: "generated-private-lease" }),
    acquire: async () => ({ finish: async () => { finishes++; return new Float32Array(1600).fill(0.1); }, discard: async () => {} }),
    upload: async () => { uploads++; }, cancel: async () => { cancellations++; },
  });
  try {
    await controller.start("generated-device", shortcut);
    await controller.cancel();
    await controller.start("generated-device");
    await controller.finish(shortcut);
    await controller.cancel("Generated stale shortcut cleanup.", shortcut);
    assert.equal(controller.getState().phase, "recording");
    assert.equal(controller.getState().id, "generated-capture-2");
    assert.equal(finishes, 0); assert.equal(uploads, 0); assert.equal(cancellations, 1);
    await controller.finish();
    assert.equal(finishes, 1); assert.equal(uploads, 1);
    controller.observe("generated-capture-2", "completed", null);
  } finally { controller.dispose(); }
});

test("a dictation queued behind one whose late lease can't be cancelled is discarded instead of admitted", async () => {
  const first = Promise.withResolvers<CaptureLease>(); let begun = 0, opened = 0, discarded = 0, refuse = true;
  const controller = new SpeechCaptureController({
    begin: () => { begun++; return first.promise; },
    acquire: async () => { opened++; return { ready: Promise.resolve(), finish: async () => new Float32Array(160), discard: async () => { discarded++; } }; },
    upload: async () => {}, cancel: async (lease) => { assert.equal(lease.id, "generated-first"); if (refuse) throw new Error("Generated cancel failure."); },
  });
  try {
    await controller.start(); await controller.cancel(); await controller.start();
    assert.equal(opened, 2); assert.equal(controller.getState().phase, "recording");
    first.resolve({ id: "generated-first", token: "generated-lease" }); await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(begun, 1); assert.equal(discarded, 2);
    assert.deepEqual([controller.getState().phase, controller.getState().cleanupPending], ["failed", true]);
    assert.match(controller.getState().error ?? "", /not confirmed as discarded/);
    refuse = false; await controller.cancel();
    assert.deepEqual(controller.getState(), { phase: "idle", id: null, error: null, cleanupPending: false });
  } finally { controller.dispose(); }
});

test("audio that waited for admission is wiped as soon as the dictation is cancelled", async (t) => {
  const wiped: number[] = [], fill = Uint8Array.prototype.fill;
  t.mock.method(Uint8Array.prototype, "fill", function (this: Uint8Array, ...args: Parameters<Uint8Array["fill"]>) { if (args[0] === 0 && this.some(Boolean)) wiped.push(this.length); return fill.apply(this, args); });
  let receive: (samples: Float32Array) => void = () => {};
  const controller = new SpeechCaptureController({
    begin: () => new Promise<never>(() => {}),
    acquire: async (_device, _signal, _failed, received) => { receive = received; return { ready: Promise.resolve(), finish: async () => new Float32Array(), discard: async () => {} }; },
    upload: async () => {}, append: async () => assert.fail("Nothing was admitted."), read: async () => ({ text: "", revision: 0 }), finishStream: async () => "", cancel: async () => {},
  });
  await controller.start(); receive(Float32Array.of(0.5, 0.25)); assert.deepEqual(wiped, []);
  await controller.cancel(); assert.deepEqual(wiped, [4]);
  const late = Float32Array.of(0.5); receive(late); assert.deepEqual([...late], [0]);
  controller.dispose();
});
