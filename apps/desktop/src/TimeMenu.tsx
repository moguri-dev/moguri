import { useRef, useState } from "react";
import { attentionSnoozeChoices } from "@moguri-dev/sdk";
import { AnchoredMenu } from "./AnchoredMenu.tsx";
import { Icon } from "./Icon.tsx";
import { localInput, sendLaterChoices } from "./inbox.ts";
import { clockTime, shortDayTime } from "./times.tsx";

const HOUR = 3_600_000, YEAR = 365 * 24 * HOUR;
type Choice<Until> = { id: string; label: string; until: Until };
type Shared = { label: string; text?: string; disabled?: boolean; open: boolean; setOpen: (open: boolean) => void };

/** A clock button that offers a few fixed times, or one the user picks. */
function TimeMenu<Until extends string | null>({ label, disabled = false, text, open, setOpen, menu, title, action, choices, onChoose }: Shared & {
  menu: string; title: string; action: string; choices: (now: Date) => Choice<Until>[]; onChoose: (until: Until | string) => void;
}) {
  const trigger = useRef<HTMLButtonElement>(null), [custom, setCustom] = useState<string | null>(null);
  const now = new Date(), picked = custom ? new Date(custom) : null, time = picked?.getTime() ?? NaN;
  // A local time that a clock change skips reads back as another time, so it is refused instead of moved.
  const valid = picked !== null && time > now.getTime() && time - now.getTime() <= YEAR && localInput(picked) === custom;
  const close = () => { setOpen(false); setCustom(null); };
  const choose = (until: Until | string) => { close(); onChoose(until); };
  return <>
    <button ref={trigger} type="button" className={text ? undefined : "icon-button"} aria-label={label} title={text ? undefined : title} aria-haspopup="dialog" aria-expanded={open} disabled={disabled}
      onClick={() => open ? close() : setOpen(true)}><Icon name="Clock" />{text}</button>
    {open && <AnchoredMenu label={menu} trigger={trigger} close={close} className="time-menu">
      <div className="time-choices" onKeyDown={(event) => {
        if (event.key !== "ArrowDown" && event.key !== "ArrowUp" || !(event.target instanceof HTMLButtonElement)) return;
        const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("button")], index = buttons.indexOf(event.target);
        event.preventDefault(); buttons[(index + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length]?.focus();
      }}>
        {choices(now).map((choice) => <button type="button" className="quiet" key={choice.id} onClick={() => choose(choice.until)}>
          <span>{choice.label}</span>{choice.until && <time dateTime={choice.until}>{new Date(choice.until).toDateString() === now.toDateString() ? clockTime(choice.until) : shortDayTime(choice.until)}</time>}</button>)}
        <button type="button" className="quiet time-custom" aria-expanded={custom !== null} onClick={() => setCustom(custom === null ? localInput(new Date(now.getTime() + 24 * HOUR)) : null)}><span>Custom...</span></button>
      </div>
      {custom !== null && <form className="time-picker" onSubmit={(event) => { event.preventDefault(); event.stopPropagation(); if (valid) choose(new Date(time).toISOString()); }}>
        <input type="datetime-local" aria-label={`${menu} this time`} autoFocus required value={custom} min={localInput(now)} max={localInput(new Date(now.getTime() + YEAR))} onChange={(event) => setCustom(event.target.value)} />
        <button type="submit" className="primary" disabled={!valid}>{action}</button>
      </form>}
    </AnchoredMenu>}
  </>;
}
export const SnoozeMenu = ({ onSnooze, ...props }: Shared & { onSnooze: (until: string | null) => void }) =>
  <TimeMenu<string | null> {...props} menu="Snooze until" title="Snooze" action="Snooze" choices={attentionSnoozeChoices} onChoose={onSnooze} />;
export const SendLaterMenu = ({ onSendLater, ...props }: Shared & { onSendLater: (at: string) => void }) =>
  <TimeMenu {...props} menu="Send at" title="Send later" action="Schedule" choices={sendLaterChoices} onChoose={onSendLater} />;
