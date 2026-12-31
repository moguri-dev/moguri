import { useEffect, useRef, useState, type RefObject } from "react";

/** How long a banner that needs no answer stays. */
export const BANNER_MS = 150_000;
const FADE_MS = 400;

/**
 * Fades out a banner nobody has to answer, then closes it. The time starts again while the pointer or the keyboard focus is on it.
 * Set `data-leaving` from the returned value; `subject` starts a new count when the banner shows something else, and null stops it.
 */
export function useAutoClose(element: RefObject<HTMLElement | null>, subject: string | null, close: () => void): boolean {
  const [leaving, setLeaving] = useState(false), latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    setLeaving(false);
    if (!subject) return;
    let timer: ReturnType<typeof setTimeout>;
    const start = () => { timer = setTimeout(() => {
      const node = element.current;
      if (node?.matches(":hover") || node?.contains(document.activeElement)) { start(); return; }
      setLeaving(true); timer = setTimeout(() => latest.current(), FADE_MS);
    }, BANNER_MS); };
    start();
    return () => clearTimeout(timer);
  }, [subject, element]);
  return leaving;
}
