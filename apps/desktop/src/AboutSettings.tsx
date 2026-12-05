import { useEffect, useState } from "react";
import { PROTOCOL_VERSION, SDK_BUILD, aboutText, type BuildInfo, type MoguriSdk } from "@moguri-dev/sdk";
import { Alert } from "./Alert.tsx";
import { UpdateActions } from "./UpdateActions.tsx";

type About = Awaited<ReturnType<Window["moguri"]["about"]>>;

/** One row per shipped component, with the exact version and full commit (D85). */
export function AboutDetails({ about }: { about: About }) {
  const components: BuildInfo[] = [about.desktop, ...(about.tui ? [about.tui] : []), SDK_BUILD];
  return <>
    <table className="about-builds">
      <caption>Installed components</caption>
      <thead><tr><th scope="col">Component</th><th scope="col">Version</th><th scope="col">Commit</th></tr></thead>
      <tbody>{components.map((component) => <tr key={component.name}>
        <th scope="row">{component.name}</th><td><code>{component.version}</code></td>
        <td>{component.commit ? <code title={component.commit}>{component.commit}</code> : <span className="fine-print">Not recorded</span>}</td>
      </tr>)}</tbody>
    </table>
    <dl className="facts">
      <dt>Protocol</dt><dd>{PROTOCOL_VERSION}</dd>
      <dt>Electron</dt><dd>{about.runtimes.electron}</dd><dt>Chromium</dt><dd>{about.runtimes.chrome}</dd>
      <dt>Node.js</dt><dd>{about.runtimes.node}</dd><dt>Platform</dt><dd>{about.runtimes.platform}</dd>
    </dl>
  </>;
}

export function AboutSettings({ sdk, disabled, prepareMaintenance }: { sdk: MoguriSdk; disabled: boolean; prepareMaintenance: () => Promise<void> }) {
  const [about, setAbout] = useState<About | null>(null), [error, setError] = useState(""), [copied, setCopied] = useState(false);
  useEffect(() => {
    let current = true;
    void window.moguri.about().then((value) => { if (current) setAbout(value); })
      .catch((error: unknown) => { if (current) setError(error instanceof Error ? error.message : "Version details are unavailable."); });
    return () => { current = false; };
  }, []);
  const copy = async () => {
    if (!about) return;
    await window.moguri.copyText(aboutText([about.desktop, ...(about.tui ? [about.tui] : []), SDK_BUILD], PROTOCOL_VERSION));
    setCopied(true);
  };
  return <section aria-labelledby="about-moguri-title">
    <h3 id="about-moguri-title">Moguri</h3>
    {!about && !error && <p role="status">Reading version details…</p>}
    {about && <AboutDetails about={about} />}
    {about && <div className="button-row"><button type="button" onClick={() => void copy().catch((error: unknown) => setError(error instanceof Error ? error.message : "Copy failed."))}>Copy version details</button>
      <span role="status" className="fine-print">{copied ? "Copied." : ""}</span></div>}
    <h3>Updates</h3>
    <UpdateActions sdk={sdk} disabled={disabled} prepareMaintenance={prepareMaintenance} />
    <p className="fine-print">Type <code>/about</code> in any chat to open this page. Update access tokens are in General.</p>
    {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}
  </section>;
}
