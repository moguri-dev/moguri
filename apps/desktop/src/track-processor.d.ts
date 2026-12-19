/** Chromium reads audio tracks directly on the window; TypeScript's DOM library has no type for it yet. */
declare class MediaStreamTrackProcessor {
  constructor(init: { track: MediaStreamTrack; maxBufferSize?: number });
  readonly readable: ReadableStream<AudioData>;
}
