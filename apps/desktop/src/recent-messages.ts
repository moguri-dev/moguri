import { startTransition, useEffect, useState } from "react";
import type { PublicMessage } from "@moguri-dev/sdk";

export const HISTORY_PAGE = 150;
const FIRST_SHOWN = 12, FILL_STEP = 24;

/** Index from which the newest `shown` readable messages start, never more than one history page back. Tool calls show as activity rows, so they don't count. */
export function recentStart(messages: readonly PublicMessage[], shown: number): number {
  const oldest = Math.max(0, messages.length - HISTORY_PAGE);
  let index = messages.length, readable = 0;
  while (index > oldest && readable < shown) if (messages[--index]!.role !== "tool") readable++;
  return index;
}

/**
 * Where a newly opened transcript starts: the newest screenful first, so the chat is readable at once, then the rest of the newest page in
 * small interruptible steps. The caller mounts one transcript per chat.
 */
export function useRecentStart(messages: readonly PublicMessage[]): { start: number; filling: boolean } {
  const [shown, setShown] = useState(FIRST_SHOWN);
  const start = recentStart(messages, shown), filling = start > Math.max(0, messages.length - HISTORY_PAGE);
  useEffect(() => {
    // Once the page is complete it stays complete while the chat grows.
    if (!filling) { setShown(Infinity); return; }
    const timer = setTimeout(() => startTransition(() => setShown((value) => value + FILL_STEP)));
    return () => clearTimeout(timer);
  }, [filling, shown]);
  return { start, filling };
}
