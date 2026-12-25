import { useRef, useState } from "react";
import { attentionSnoozeChoices } from "@moguri-dev/sdk";
import { AnchoredMenu } from "./AnchoredMenu.tsx";
import { Icon } from "./Icon.tsx";
import { localInput } from "./inbox.ts";
import { clockTime, shortDayTime } from "./times.tsx";

const HOUR = 3_600_000, YEAR = 365 * 24 * HOUR;

/** A clock button that offers when to bring something back: a few fixed times, no time at all, or one the user picks. */
export function SnoozeMenu({ label, disabled = false, text, open, setOpen, onSnooze }: {
  label: string; disabled?: boolean; text?: string; open: boolean; setOpen: (open: boolean) => void; onSnooze: (until: string | null) => void;
}) {
  const trigger = useRef<HTMLButtonElement>(null), [custom, setCustom] = useState<string | null>(null);
  const now = new Date(), time = custom ? new Date(custom).getTime() : NaN, valid = time > now.getTime() && time - now.getTime() <= YEAR;
  const close = () => { setOpen(false); setCustom(null); };
  const choose = (until: string | null) => { close(); onSnooze(until); };
  return <>
    <button ref={trigger} type="button" className={text ? undefined : "icon-button"} aria-label={label} title={text ? undefined : "Snooze"} aria-haspopup="dialog" aria-expanded={open} disabled={disabled}
      onClick={() => open ? close() : setOpen(true)}><Icon name="Clock" />{text}</button>
    {open && <AnchoredMenu label="Snooze until" trigger={trigger} close={close} className="snooze-menu">
      <div className="snooze-choices" onKeyDown={(event) => {
        if (event.key !== "ArrowDown" && event.key !== "ArrowUp" || !(event.target instanceof HTMLButtonElement)) return;
        const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("button")], index = buttons.indexOf(event.target);
        event.preventDefault(); buttons[(index + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length]?.focus();
      }}>
        {attentionSnoozeChoices(now).map((choice) => <button type="button" className="quiet" key={choice.id} onClick={() => choose(choice.until)}>
          <span>{choice.label}</span>{choice.until && <time dateTime={choice.until}>{new Date(choice.until).toDateString() === now.toDateString() ? clockTime(choice.until) : shortDayTime(choice.until)}</time>}</button>)}
        <button type="button" className="quiet snooze-custom" aria-expanded={custom !== null} onClick={() => setCustom(custom === null ? localInput(new Date(now.getTime() + 24 * HOUR)) : null)}><span>Custom...</span></button>
      </div>
      {custom !== null && <form className="snooze-time" onSubmit={(event) => { event.preventDefault(); if (valid) choose(new Date(time).toISOString()); }}>
        <input type="datetime-local" aria-label="Snooze until this time" autoFocus required value={custom} min={localInput(now)} max={localInput(new Date(now.getTime() + YEAR))} onChange={(event) => setCustom(event.target.value)} />
        <button type="submit" className="primary" disabled={!valid}>Snooze</button>
      </form>}
    </AnchoredMenu>}
  </>;
}
