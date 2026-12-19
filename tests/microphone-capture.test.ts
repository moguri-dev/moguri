import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { captureBrowserAudio } from "../apps/desktop/src/browser-audio.ts";
import { SpeechResampler } from "../apps/desktop/src/speech-resampler.ts";
import { ciTime } from "./fixtures/time-scale.ts";

const resample = (input: Float32Array, rate: number, frame: number) => {
  const resampler = new SpeechResampler(rate, 16_000), output: number[] = [];
  for (let offset = 0; offset < input.length; offset += frame) output.push(...resampler.push(input.slice(offset, offset + frame)));
  return [...output, ...resampler.flush()];
};

test("resampling keeps the whole duration, level and edges for every common microphone rate and any frame size", () => {
  for (const rate of [16_000, 24_000, 44_100, 48_000, 96_000]) {
    const level = new Float32Array(rate / 2).fill(0.5), output = resample(level, rate, rate / 100);
    assert.equal(output.length, 8000, `${rate} Hz lost or added audio`);
    assert.ok(output.slice(40, -40).every((value) => Math.abs(value - 0.5) < 0.001));
    assert.ok(Math.abs(output[0]!) > 0.2 && Math.abs(output.at(-1)!) > 0.2, `${rate} Hz lost an edge sample`);
    const tone = Float32Array.from({ length: rate / 10 }, (_, index) => Math.sin(2 * Math.PI * 440 * index / rate));
    assert.deepEqual(resample(tone, rate, 137), resample(tone, rate, 4096));
    const expected = resample(tone, rate, 480).slice(100, 1500);
    assert.ok(expected.every((value, index) => Math.abs(value - Math.sin(2 * Math.PI * 440 * (index + 100) / 16_000)) < 0.01));
  }
  const hiss = Float32Array.from({ length: 4800 }, (_, index) => Math.sin(2 * Math.PI * 12_000 * index / 48_000));
  assert.ok(resample(hiss, 48_000, 480).slice(50, -50).every((value) => Math.abs(value) < 0.02), "audio above 8 kHz must not alias into speech");
  assert.throws(() => new SpeechResampler(0, 16_000), /unsupported sample rate/);
});

/** A generated microphone: 10 ms frames on the capture clock, delivered late like a Bluetooth headset. */
function generatedMicrophone(t: TestContext, options: { latencyMs: number; openMs?: number }) {
  const originals = ["window", "navigator", "MediaStreamTrackProcessor"].map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const);
  t.after(() => { for (const [key, value] of originals) { if (value) Object.defineProperty(globalThis, key, value); else Reflect.deleteProperty(globalThis, key); } });
  const grants = { open: 0, constraints: undefined as MediaStreamConstraints | undefined };
  const track = Object.assign(new EventTarget(), { readyState: "live", getSettings: () => ({ deviceId: "default" }), stop() { this.readyState = "ended"; } });
  const stream = { getTracks: () => [track], getAudioTracks: () => [track], getVideoTracks: () => [] };
  const voice = { level: 0.5, stalled: false, ended: false, releaseFails: false };
  Object.defineProperty(globalThis, "window", { configurable: true, value: { moguri: {
    audioPermission: async (input: unknown) => { assert.deepEqual(input, { profileId: "generated-profile", sessionId: "generated-chat", purpose: "capture" }); grants.open++; return "generated-grant"; },
    releaseAudioPermission: async () => { await new Promise((resolve) => setImmediate(resolve)); if (voice.releaseFails) throw new Error("Generated release failure."); grants.open--; },
  } } });
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { mediaDevices: { getUserMedia: async (constraints: MediaStreamConstraints) => {
    grants.constraints = constraints; await new Promise((resolve) => setTimeout(resolve, options.openMs ?? 0)); return stream;
  } } } });
  Object.defineProperty(globalThis, "MediaStreamTrackProcessor", { configurable: true, value: class {
    readable = new ReadableStream<unknown>({ start(controller) {
      let at = performance.now();
      const timer = setInterval(() => {
        if (voice.ended) { clearInterval(timer); controller.close(); return; }
        if (voice.stalled) return;
        for (; at + 10 + options.latencyMs <= performance.now(); at += 10) {
          const level = voice.level;
          controller.enqueue({ timestamp: at * 1000, duration: 10_000, sampleRate: 48_000, numberOfFrames: 480, numberOfChannels: 2, close() {},
            copyTo: (target: Float32Array, plane: { planeIndex: number }) => { target.fill(plane.planeIndex ? 0 : level * 2); } });
        }
      }, 5);
      track.stop = () => { track.readyState = "ended"; clearInterval(timer); };
    } });
  } });
  return { track, grants, voice };
}

test("the recorder delivers the first microphone frame and everything spoken up to the stop despite device latency", { timeout: ciTime(10_000) }, async (t) => {
  const microphone = generatedMicrophone(t, { latencyMs: 120 }), heard: number[] = [];
  const recorder = await captureBrowserAudio("generated-profile", "generated-chat", "default", new AbortController().signal, (error) => assert.fail(error),
    (samples) => { heard.push(...samples); });
  let listening = false; void recorder.ready!.then(() => { listening = true; });
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(listening, false, "an open device without audio is not listening");
  await recorder.ready;
  await new Promise((resolve) => setTimeout(resolve, 300));
  const stopped = performance.now();
  await recorder.finish();
  const tail = performance.now() - stopped;
  assert.ok(Math.abs(heard[20]! - 0.5) < 0.01, "the first samples must be speech, not silence");
  assert.ok(heard.length >= (40 + 300 + 100) * 16, `only ${heard.length / 16} ms arrived`);
  assert.ok(tail >= 200 && tail < ciTime(1500), `the tail took ${tail} ms`);
  assert.equal(microphone.track.readyState, "ended"); assert.equal(microphone.grants.open, 0);
  assert.deepEqual(microphone.grants.constraints?.audio, { channelCount: { ideal: 1 }, echoCancellation: false, noiseSuppression: false, autoGainControl: false });
});

test("a capture cancelled while the device opens closes the late microphone and returns its grant", async (t) => {
  const microphone = generatedMicrophone(t, { latencyMs: 0, openMs: 50 }), abort = new AbortController();
  const opening = captureBrowserAudio("generated-profile", "generated-chat", "default", abort.signal, (error) => assert.fail(error), () => assert.fail("No audio may be delivered."));
  setTimeout(() => abort.abort(), 10);
  await assert.rejects(opening, { name: "AbortError" });
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.equal(microphone.track.readyState, "ended"); assert.equal(microphone.grants.open, 0);
});

test("a microphone that stalls before the end of the dictation is reported instead of finishing with words missing", { timeout: ciTime(10_000) }, async (t) => {
  const microphone = generatedMicrophone(t, { latencyMs: 0 });
  const recorder = await captureBrowserAudio("generated-profile", "generated-chat", "default", new AbortController().signal, () => assert.fail("The stop itself reports the failure."), () => {});
  await recorder.ready; microphone.voice.stalled = true;
  await assert.rejects(recorder.finish(), /stopped sending audio before the end/);
  await recorder.discard();
  assert.equal(microphone.track.readyState, "ended"); assert.equal(microphone.grants.open, 0);
});

test("discarding reports a microphone grant that was not released, and discarding again releases it once", async (t) => {
  const microphone = generatedMicrophone(t, { latencyMs: 0 });
  const recorder = await captureBrowserAudio("generated-profile", "generated-chat", "default", new AbortController().signal, (error) => assert.fail(error), () => {});
  await recorder.ready; microphone.voice.releaseFails = true;
  await assert.rejects(recorder.discard(), /Generated release failure/); assert.equal(microphone.grants.open, 1);
  microphone.voice.releaseFails = false;
  await Promise.all([recorder.discard(), recorder.discard()]); assert.equal(microphone.grants.open, 0);
});

test("a recorder that ends without any audio stops waiting for the first frame", { timeout: ciTime(10_000) }, async (t) => {
  const microphone = generatedMicrophone(t, { latencyMs: 0 }); microphone.voice.ended = true;
  const recorder = await captureBrowserAudio("generated-profile", "generated-chat", "default", new AbortController().signal, (error) => assert.fail(error), () => assert.fail("No audio was captured."));
  const ready = assert.rejects(recorder.ready!, /closed before any audio arrived/);
  await recorder.finish(); await ready; assert.equal(microphone.grants.open, 0);
});
