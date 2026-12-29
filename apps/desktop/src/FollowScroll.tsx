import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Icon } from "./Icon.tsx";
import { Tooltip } from "./Tooltip.tsx";

/** Keeps a chat's transcript at its end until the reader scrolls up. `chat` names the chat; `end` changes when something new arrives. */
export function useFollowScroll(chat: string, end: string) {
  const scroll = useRef<HTMLDivElement>(null), content = useRef<HTMLDivElement>(null);
  const follow = useRef(true), last = useRef({ top: 0, content: 0, view: 0 });
  // `away`: the reader left the end of the chat. `unseen`: messages arrived since. `pastStart`: there is something above to go back to.
  const [away, setAway] = useState(false), [unseen, setUnseen] = useState(false), [pastStart, setPastStart] = useState(false), [startJump, setStartJump] = useState(0);
  const setFollow = (value: boolean) => { follow.current = value; setAway(!value); if (value) setUnseen(false); };
  const remember = (view: HTMLDivElement) => {
    last.current = { top: view.scrollTop, content: view.scrollHeight, view: view.clientHeight };
    setPastStart(view.scrollTop > 200);
  };
  const toBottom = (view: HTMLDivElement) => { view.scrollTop = view.scrollHeight; remember(view); };
  useEffect(() => { setFollow(true); }, [chat]);
  useLayoutEffect(() => {
    const view = scroll.current;
    if (!startJump || !view) return;
    view.scrollTop = 0; remember(view); view.focus({ preventScroll: true });
  }, [startJump]);
  useEffect(() => {
    const view = scroll.current;
    if (!view) return;
    const observer = new ResizeObserver(() => { if (follow.current) toBottom(view); });
    observer.observe(view); if (content.current) observer.observe(content.current);
    return () => observer.disconnect();
  }, [chat]);
  useEffect(() => {
    if (follow.current) { if (scroll.current) toBottom(scroll.current); } else setUnseen(true);
  }, [end, chat]);
  const onScroll = () => {
    const view = scroll.current!;
    // Content can grow between a scroll to the bottom and its scroll event, so only moving up stops following.
    // Shorter content or a resized view also moves the position up, without the reader scrolling.
    const resized = view.clientHeight !== last.current.view || view.scrollHeight < last.current.content;
    if (view.scrollHeight - view.scrollTop - view.clientHeight < 100) setFollow(true);
    else if (view.scrollTop < last.current.top && !resized) setFollow(false);
    remember(view);
  };
  return { scroll, content, away, unseen, pastStart, onScroll, stopFollowing: () => setFollow(false),
    toStart: () => { setFollow(false); setStartJump((value) => value + 1); },
    toEnd: () => { const view = scroll.current; if (!view) return; setFollow(true); toBottom(view); view.focus({ preventScroll: true }); } };
}
/** The buttons over a transcript that go to its first prompt and its end. */
export function TimelineJumps({ first, away, unseen, toFirst, toEnd }: { first: boolean; away: boolean; unseen: boolean; toFirst: () => void; toEnd: () => void }) {
  return <>
    {first && <Tooltip content="Go to first prompt"><button type="button" className="timeline-jump timeline-jump-start"
      aria-label="Go to first prompt" onClick={toFirst}><Icon name="ArrowUp" /></button></Tooltip>}
    {away && <Tooltip content={unseen ? "Go to new messages" : "Go to latest message"}><button type="button" className="timeline-jump timeline-jump-end" data-unseen={unseen || undefined}
      aria-label={unseen ? "Go to new messages" : "Go to latest message"} onClick={toEnd}>
      <Icon name="ArrowDown" />{unseen && <span>New messages</span>}</button></Tooltip>}
  </>;
}
