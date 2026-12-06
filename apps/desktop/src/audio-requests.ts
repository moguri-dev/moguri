const RELEASE_TIMEOUT_MS = 2000, RELEASE_POLL_MS = 20;

/**
 * Runs microphone permission requests one at a time. Quick focus changes start a new standby request before the aborted one
 * has answered, so a later request waits its turn instead of failing.
 */
export class AudioRequestQueue {
  private tail: Promise<unknown> = Promise.resolve();
  run<T>(request: () => Promise<T>): Promise<T> {
    const result = this.tail.then(request);
    this.tail = result.catch(() => {});
    return result;
  }
  /** Gives an aborted requester time to return its late grant. False means the microphone is still in use. */
  async released(granted: () => boolean, timeoutMs = RELEASE_TIMEOUT_MS): Promise<boolean> {
    const deadline = performance.now() + timeoutMs;
    while (granted()) {
      if (performance.now() >= deadline) return false;
      await new Promise((resolve) => setTimeout(resolve, RELEASE_POLL_MS));
    }
    return true;
  }
}
