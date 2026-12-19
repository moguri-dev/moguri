import { MAX_SPEECH_SAMPLES, SPEECH_SAMPLE_RATE } from "@moguri-dev/sdk";
import type { CaptureRecorder } from "./dictation.ts";
import { SpeechResampler } from "./speech-resampler.ts";

export interface MicrophoneChoice { id: string; label: string }
const active = (signal: AbortSignal) => signal.throwIfAborted();
const stopTracks = (stream: MediaStream | undefined) => { for (const track of stream?.getTracks() ?? []) track.stop(); };
// The recognizer wants the plain microphone signal: call processing (echo, noise, gain) fades in and swallows quiet first words.
const microphoneConstraints = (deviceId: string): MediaStreamConstraints => {
  if (deviceId !== "default" && !navigator.mediaDevices.getSupportedConstraints().deviceId) throw new Error("This audio engine cannot enforce exact device selection. No default microphone was opened.");
  return { audio: { ...(deviceId === "default" ? {} : { deviceId: { exact: deviceId } }), channelCount: { ideal: 1 },
    echoCancellation: false, noiseSuppression: false, autoGainControl: false }, video: false };
};
const checkMicrophone = (stream: MediaStream, deviceId: string) => {
  const tracks = stream.getAudioTracks();
  if (tracks.length !== 1 || stream.getVideoTracks().length || tracks[0]?.readyState !== "live" ||
    deviceId !== "default" && tracks[0]?.getSettings().deviceId !== deviceId) throw new Error("The audio stream did not match the exact selected microphone. No input was substituted.");
};
/** Everyone closing a microphone shares one release of its grant, and a release that failed can be tried again. */
function microphoneGrant() {
  let held: string | undefined, releasing: Promise<void> | undefined;
  return {
    hold: (id: string | undefined) => { held = id; },
    release: (): Promise<void> => {
      const id = held;
      if (id === undefined) return Promise.resolve();
      return releasing ??= window.moguri.releaseAudioPermission(id).then(() => { held = undefined; }).finally(() => { releasing = undefined; });
    },
  };
}
export interface BrowserMicrophonePreparation {
  claim(profileId: string, sessionId: string, deviceId: string, signal: AbortSignal): Promise<MediaStream>;
  close(): Promise<void>;
}
export async function prepareBrowserMicrophone(profileId: string, sessionId: string, deviceId: string, signal: AbortSignal): Promise<BrowserMicrophonePreparation | undefined> {
  const permission = microphoneGrant();
  let stream: MediaStream | undefined, transferred = false;
  const close = async () => {
    signal.removeEventListener("abort", abort);
    if (!transferred) stopTracks(stream);
    await permission.release();
  };
  const abort = () => { void close().catch((error: unknown) => console.error("Original standby microphone cleanup failed:", error instanceof Error ? error.message : "unconfirmed cleanup")); };
  signal.addEventListener("abort", abort, { once: true });
  try {
    active(signal);
    const grant = await window.moguri.audioPermission({ profileId, sessionId, purpose: "standby" });
    permission.hold(grant ?? undefined); active(signal);
    if (grant === null) { await close(); return; }
    stream = await navigator.mediaDevices.getUserMedia(microphoneConstraints(deviceId)); active(signal);
    checkMicrophone(stream, deviceId);
    return { close, claim: async (profile, session, device, captureSignal) => {
      active(signal); active(captureSignal);
      if (transferred || profile !== profileId || session !== sessionId || device !== deviceId || !stream) throw new Error("This standby microphone belongs to another exact composer/device or capture. No stream was borrowed.");
      checkMicrophone(stream, deviceId);
      transferred = true;
      // Reading starts at once; returning the spent grant must not cost the first words.
      void close().catch((error: unknown) => console.error("Original standby microphone grant was not returned:", error instanceof Error ? error.message : "unconfirmed cleanup"));
      return stream;
    } };
  } catch (error) { await close(); throw error; }
}
export async function listMicrophones(profileId: string, signal: AbortSignal): Promise<MicrophoneChoice[]> {
  let permission: string | undefined, stream: MediaStream | undefined;
  try {
    active(signal); permission = await window.moguri.audioPermission({ profileId, purpose: "devices" }); active(signal);
    stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false }); active(signal);
    const devices = await navigator.mediaDevices.enumerateDevices(); active(signal);
    const inputs = devices.filter((device) => device.kind === "audioinput");
    if (inputs.length > 128) throw new Error("The audio engine returned more than 128 microphones. The list was not silently truncated.");
    return inputs.map((device, index) => ({ id: device.deviceId, label: device.label || `Microphone ${index + 1}` }));
  } finally { stopTracks(stream); if (permission) await window.moguri.releaseAudioPermission(permission); }
}

const FRAME_SAMPLES = 4096;
/** Audio spoken up to the stop is still travelling from the device, and people release the key on the last syllable. */
const TAIL_MS = 200, TAIL_DEADLINE_MS = 1500, FIRST_FRAME_MS = 5000;
/** Frames wait here while the page is busy, so a blocked renderer never drops audio. One frame is about 10 ms. */
const QUEUED_FRAMES = 12_000;

function monoSamples(data: AudioData): Float32Array {
  const mono = new Float32Array(data.numberOfFrames), plane = new Float32Array(data.numberOfFrames);
  for (let channel = 0; channel < data.numberOfChannels; channel++) {
    data.copyTo(plane, { planeIndex: channel, format: "f32-planar" });
    for (let index = 0; index < plane.length; index++) mono[index]! += plane[index]! / data.numberOfChannels;
  }
  plane.fill(0);
  return mono;
}

/**
 * Opens the microphone and reads its track directly from the first frame. There is no audio graph or output device to start,
 * and every frame carries its capture time, so `ready` means real audio arrived and `finish` knows when the last word is in.
 */
export async function captureBrowserAudio(profileId: string, sessionId: string, deviceId: string, signal: AbortSignal, failed: (error: Error) => void,
  received: (samples: Float32Array) => void, microphone?: BrowserMicrophonePreparation): Promise<CaptureRecorder> {
  const permission = microphoneGrant();
  let stream: MediaStream | undefined;
  let reader: ReadableStreamDefaultReader<AudioData> | undefined, finalizing: Promise<Float32Array> | undefined;
  let startup: ReturnType<typeof setTimeout> | undefined, tail: ReturnType<typeof setTimeout> | undefined;
  let resampler: SpeechResampler | undefined, pending = new Float32Array(FRAME_SAMPLES), buffered = 0, samples = 0;
  let error: Error | undefined, stopAt = Infinity;
  const started = Promise.withResolvers<void>(), ended = Promise.withResolvers<void>();
  void started.promise.catch(() => {});
  // Runs again when a device or grant arrives after a cancel, so nothing that opened late stays open.
  const close = async () => {
    clearTimeout(startup); clearTimeout(tail); signal.removeEventListener("abort", abort);
    for (const track of stream?.getTracks() ?? []) track.removeEventListener("ended", disconnected);
    stopTracks(stream); pending.fill(0);
    // Nothing happens here once audio has arrived; otherwise whoever waits for the first frame must not wait forever.
    started.reject(error ?? new Error("The microphone closed before any audio arrived."));
    await Promise.all([reader?.cancel().catch(() => {}), permission.release()]);
  };
  const end = (reason: Error) => {
    if (error) return;
    error = reason; started.reject(reason); ended.resolve();
    void close().catch((error: unknown) => console.error("Original microphone cleanup failed:", error instanceof Error ? error.message : "unconfirmed media cleanup"));
  };
  const fail = (reason: Error) => { if (!error) { end(reason); failed(reason); } };
  const disconnected = () => fail(new Error("The selected microphone disconnected. No other input device was substituted."));
  const abort = () => end(new DOMException("Original microphone capture cancelled. Raw audio was discarded.", "AbortError"));
  const emit = () => { if (buffered) { received(pending.slice(0, buffered)); pending.fill(0); buffered = 0; } };
  const write = (chunk: Float32Array) => {
    for (let offset = 0; offset < chunk.length && samples < MAX_SPEECH_SAMPLES;) {
      const count = Math.min(chunk.length - offset, FRAME_SAMPLES - buffered, MAX_SPEECH_SAMPLES - samples);
      pending.set(chunk.subarray(offset, offset + count), buffered);
      offset += count; buffered += count; samples += count;
      if (buffered === FRAME_SAMPLES) emit();
    }
    chunk.fill(0);
  };
  const read = async (source: ReadableStreamDefaultReader<AudioData>) => {
    while (!error) {
      const { value, done } = await source.read();
      if (done) break;
      let capturedUntil: number;
      try {
        if (error) break;
        const now = performance.now(), stamp = (value.timestamp + value.duration) / 1000;
        capturedUntil = Math.abs(now - stamp) < 5000 ? stamp : now;
        if (resampler?.inputRate !== value.sampleRate) { if (resampler) write(resampler.flush()); resampler = new SpeechResampler(value.sampleRate, SPEECH_SAMPLE_RATE); }
        const mono = monoSamples(value);
        write(resampler.push(mono)); mono.fill(0);
      } finally { value.close(); }
      clearTimeout(startup); started.resolve();
      if (capturedUntil >= stopAt || samples >= MAX_SPEECH_SAMPLES) break;
    }
    ended.resolve();
  };
  signal.addEventListener("abort", abort, { once: true });
  try {
    active(signal);
    if (microphone) stream = await microphone.claim(profileId, sessionId, deviceId, signal);
    else {
      permission.hold(await window.moguri.audioPermission({ profileId, sessionId, purpose: "capture" })); active(signal);
      stream = await navigator.mediaDevices.getUserMedia(microphoneConstraints(deviceId)); active(signal);
    }
    checkMicrophone(stream, deviceId);
    const track = stream.getAudioTracks()[0]!;
    reader = new MediaStreamTrackProcessor({ track, maxBufferSize: QUEUED_FRAMES }).readable.getReader();
    track.addEventListener("ended", disconnected, { once: true });
    startup = setTimeout(() => fail(new Error("No microphone audio arrived within five seconds. Check the selected input and OS audio access.")), FIRST_FRAME_MS);
    void read(reader).catch((reason: unknown) => fail(reason instanceof Error ? reason : new Error("The microphone stream failed. Raw audio was discarded; no transcript was accepted.")));
    return {
      ready: started.promise,
      finish: () => finalizing ??= (async () => {
        stopAt = performance.now() + TAIL_MS;
        tail = setTimeout(() => end(new Error("The microphone stopped sending audio before the end of your dictation, so the last words are missing. Dictate them again.")), TAIL_DEADLINE_MS);
        await ended.promise;
        if (error) throw error;
        if (resampler) write(resampler.flush());
        emit(); await close();
        return new Float32Array();
      })(),
      discard: async () => { abort(); await close(); },
    };
  } catch (reason) { await close(); throw error ?? reason; }
}
