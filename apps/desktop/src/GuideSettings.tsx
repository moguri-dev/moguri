import { GUIDE_LEVELS, saveGuide, type GuideLevel } from "./guide.ts";
import { useGuide } from "./guide-state.ts";

export function GuideSettings({ profileId, disabled, start }: { profileId: string; disabled: boolean; start: (level: GuideLevel) => void }) {
  const guide = useGuide(profileId), level = guide.level ?? "ide";
  return <><h3>Tour and hints</h3>
    <div className="setting-editor"><label className="setting-field">Experience with coding agents<select aria-label="Experience with coding agents" value={level}
      onChange={(event) => { const next = GUIDE_LEVELS.find((entry) => entry.id === event.target.value); if (next) saveGuide(profileId, { level: next.id }); }}>
      {GUIDE_LEVELS.map((entry) => <option key={entry.id} value={entry.id}>{entry.label}</option>)}</select></label></div>
    <button type="button" disabled={disabled} onClick={() => start(level)}>{guide.tour?.status === "left" ? "Continue the tour" : "Take the tour"}</button>
    <label className="check-setting"><input type="checkbox" role="switch" aria-label="Show hints while I work" checked={guide.hints} onChange={(event) => saveGuide(profileId, { hints: event.target.checked })} />Show hints while I work</label>
  </>;
}
