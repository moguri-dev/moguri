import { useEffect, useRef, type RefObject } from "react";

/** Keeps a transcript at its newest entry until the reader scrolls up. `latest` changes when an entry is added or grows. */
export function useFollowScroll(chatId: string | undefined, latest: string): {
  scroll: RefObject<HTMLDivElement | null>; content: RefObject<HTMLDivElement | null>; scrolled: () => void; stop: () => void;
} {
  const scroll = useRef<HTMLDivElement>(null), content = useRef<HTMLDivElement>(null), follow = useRef(true), lastTop = useRef(0);
  const toBottom = (view: HTMLDivElement) => { view.scrollTop = view.scrollHeight; lastTop.current = view.scrollTop; };
  useEffect(() => { follow.current = true; }, [chatId]);
  useEffect(() => {
    const view = scroll.current;
    if (!view) return;
    const observer = new ResizeObserver(() => { if (follow.current) toBottom(view); });
    observer.observe(view); if (content.current) observer.observe(content.current);
    return () => observer.disconnect();
  }, [chatId]);
  useEffect(() => { if (follow.current && scroll.current) toBottom(scroll.current); }, [latest, chatId]);
  const scrolled = () => {
    const view = scroll.current!;
    // Content can grow between a scroll to the bottom and its scroll event, so only moving up stops following.
    if (view.scrollHeight - view.scrollTop - view.clientHeight < 100) follow.current = true;
    else if (view.scrollTop < lastTop.current) follow.current = false;
    lastTop.current = view.scrollTop;
  };
  return { scroll, content, scrolled, stop: () => { follow.current = false; } };
}
