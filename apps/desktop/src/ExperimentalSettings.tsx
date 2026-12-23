import { useEffect, useId, useState } from "react";
import type { UserSettings } from "@moguri-dev/sdk";
import { Alert } from "./Alert.tsx";
import { EXPERIMENTS, readExperiments, watchExperiments, writeExperiment, type Experiment } from "./experiments.ts";
import { host } from "./host.ts";
import { SettingsHelp, SettingsInput } from "./SettingsFields.tsx";

type Storage = Pick<globalThis.Storage, "getItem" | "setItem">;

/** Settings / Experimental (D94): one switch per registered experiment, saved for this profile as soon as it changes. */
export function ExperimentalSettings({ profileId, experiments = EXPERIMENTS, storage, values, disabled = false, onService }: {
  profileId: string; experiments?: readonly Experiment[]; storage?: Storage;
  /** The saved service settings behind experiments with a `serviceSetting`. */
  values?: UserSettings["experiments"]; disabled?: boolean; onService?: (patch: NonNullable<UserSettings["experiments"]>) => void;
}) {
  const read = () => readExperiments(profileId, storage ?? localStorage, experiments);
  const [on, setOn] = useState(() => storage || typeof localStorage !== "undefined" ? read() : new Set<string>());
  const [error, setError] = useState(""), id = useId();
  useEffect(() => { setOn(read()); setError(""); return watchExperiments(() => setOn(read())); }, [profileId, storage, experiments]);
  const isOn = (experiment: Experiment) => experiment.serviceSetting ? values?.[experiment.serviceSetting] === true : on.has(experiment.id);
  const change = (experiment: Experiment, value: boolean) => {
    setError("");
    if (experiment.serviceSetting) { onService?.({ [experiment.serviceSetting]: value }); return; }
    try { setOn(writeExperiment(profileId, experiment.id, value, storage ?? localStorage, experiments)); }
    catch (failure) {
      console.error(`Saving the experimental feature "${experiment.id}" failed:`, failure instanceof Error ? failure.message : failure);
      setError(`${experiment.title} was not saved, so it stays ${on.has(experiment.id) ? "on" : "off"}. ${failure instanceof Error ? failure.message : "The preference store refused the change."}`);
    }
  };
  return <>
    <SettingsHelp label="About experimental features" target={<h2>Experimental features</h2>}>Early features you can try before they are finished. Each switch saves when you change it, for this profile on {host.thisComputer}, and starts off.</SettingsHelp>
    <Alert as="p" className="settings-warning" tone="warning">Experimental features may change, stop working or be removed in any update.</Alert>
    {experiments.length ? <ul className="experiment-list" aria-label="Experimental features">{experiments.map((experiment) =>
      <li key={experiment.id} className="experiment-row">
        <label className="check-setting"><SettingsInput type="checkbox" checked={isOn(experiment)} disabled={Boolean(experiment.serviceSetting) && disabled} aria-describedby={`${id}-${experiment.id}`} onChange={(event) => change(experiment, event.target.checked)} />{experiment.title}</label>
        <p className="fine-print" id={`${id}-${experiment.id}`}>{experiment.description}</p>
      </li>)}</ul> : <p className="experiment-empty">No experimental features are available in this version. New ones appear here, switched off.</p>}
    {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}
  </>;
}
