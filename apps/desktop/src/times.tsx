import { useEffect, useState } from "react";
import { clockHours, formatClock, formatDayTime, formatMessageTime, formatUpcoming, type ClockHours, type Snapshot } from "@moguri-dev/sdk";

type Instant = number | string | Date;
const DAY = 24 * 3_600_000;
let hours: ClockHours = "12h";
/** App calls this before it draws a snapshot, so every time below follows the profile's clock setting. */
export function followClock(snapshot: Snapshot | null): void { hours = clockHours(snapshot?.settings.values); }
export const twelveHour = (): boolean => hours === "12h";
export const clockTime = (value: Instant): string => formatClock(value, { hours });
export const dayTime = (value: Instant): string => formatDayTime(value, { hours });
/** "Thu 03:18" within the next week, where the weekday alone says which day. */
export const shortDayTime = (value: Instant): string => `${new Date(value).toLocaleDateString("en", { weekday: "short" })} ${clockTime(value)}`;
export const upcomingTime = (value: Instant): string => formatUpcoming(value, { hours });

/** The time of a chat message. It gains its day once it is 24 hours old, also in a chat that stays open. */
export function MessageTime({ at }: { at: string | number }) {
  const [, redraw] = useState(0), when = new Date(at).getTime();
  useEffect(() => {
    const left = when + DAY + 1000 - Date.now();
    if (!(left > 0 && left <= DAY + 1000)) return;
    const timer = setTimeout(() => redraw((count) => count + 1), left);
    return () => clearTimeout(timer);
  }, [when]);
  return <time dateTime={Number.isFinite(when) ? new Date(when).toISOString() : undefined} title={dayTime(at)}>{formatMessageTime(at, { hours })}</time>;
}
