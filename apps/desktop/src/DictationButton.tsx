import { Icon } from "./Icon.tsx";

export function DictationButton({ recording, disabled, label, title, toggle, armed = false }: {
  recording: boolean; disabled: boolean; label: string; title: string; toggle: () => void; armed?: boolean;
}) {
  return <button className={`icon-button composer-mic ${recording ? "recording" : ""}`} type="button" aria-label={label}
    aria-pressed={recording} data-armed={armed ? "true" : undefined} aria-description={armed ? "Microphone armed for this composer; no audio is being recorded." : undefined} disabled={disabled} title={title}
    onKeyDown={(event) => {
      if (event.repeat && [" ", "Enter"].includes(event.key)) event.preventDefault();
    }}
    onClick={toggle}>
    <Icon name="Mic" />
  </button>;
}
