import { hostIs } from "./host.ts";
import { useRef, useState } from "react";
import type { MoguriSdk } from "@moguri-dev/sdk";
import { AboutVersions, useAbout } from "./AboutSettings.tsx";
import { Alert } from "./Alert.tsx";
import { AnchoredMenu } from "./AnchoredMenu.tsx";
import { UpdateActions } from "./UpdateActions.tsx";
import mascot from "../../../assets/moguri.svg";

/** The logo opens the installed versions and the update state, with the same update steps as Settings / About. */
export function AboutPopover({ sdk, disabled, prepareMaintenance, openDetails }: { sdk: MoguriSdk; disabled: boolean; prepareMaintenance: () => Promise<void>; openDetails: () => void }) {
  const button = useRef<HTMLButtonElement>(null), [open, setOpen] = useState(false);
  return <>
    <button ref={button} type="button" className="wordmark wordmark-button" aria-label="About Moguri" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
      <img className="brand-mascot" src={mascot} alt="" /><strong>moguri</strong><span className="release-stage">beta</span></button>
    {open && <AnchoredMenu label="About Moguri" trigger={button} close={() => setOpen(false)} className="about-popover">
      <About sdk={sdk} disabled={disabled} prepareMaintenance={prepareMaintenance} openDetails={() => { setOpen(false); openDetails(); }} /></AnchoredMenu>}
  </>;
}
function About({ sdk, disabled, prepareMaintenance, openDetails }: { sdk: MoguriSdk; disabled: boolean; prepareMaintenance: () => Promise<void>; openDetails: () => void }) {
  const { about, error } = useAbout();
  return <>
    {about ? <AboutVersions about={about} /> : !error && <p role="status">Reading version details…</p>}
    {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}
    <UpdateActions sdk={sdk} disabled={disabled} prepareMaintenance={prepareMaintenance} />
    {disabled && hostIs === "mac" && <p className="fine-print">Save or reload your open changes before you update.</p>}
    <button type="button" onClick={openDetails}>All version details</button>
  </>;
}
