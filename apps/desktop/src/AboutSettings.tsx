import { useEffect, useState } from "react";
import { PROTOCOL_VERSION, SDK_BUILD, aboutText, type BuildInfo, type MoguriSdk } from "@moguri-dev/sdk";
import { Alert } from "./Alert.tsx";
import { UpdateActions } from "./UpdateActions.tsx";
import { WhatsNewSettings } from "./WhatsNew.tsx";

type About = Awaited<ReturnType<Window["moguri"]["about"]>>;

const components = (about: About): BuildInfo[] => [about.desktop, ...(about.tui ? [about.tui] : []), SDK_BUILD];

/** The app's own build details, read once. */
export function useAbout(): { about: About | null; error: string } {
  const [about, setAbout] = useState<About | null>(null), [error, setError] = useState("");
  useEffect(() => {
    let current = true;
    void window.moguri.about().then((value) => { if (current) setAbout(value); })
      .catch((error: unknown) => { if (current) setError(error instanceof Error ? error.message : "Version details are unavailable."); });
    return () => { current = false; };
  }, []);
  return { about, error };
}

/** The versions alone, for the About popover. */
export function AboutVersions({ about }: { about: About }) {
  return <dl className="facts">
    <dt>App</dt><dd>{about.desktop.version}</dd>
    <dt>TUI and CLI</dt><dd>{about.tui?.version ?? "Not bundled"}</dd>
    <dt>SDK</dt><dd>{SDK_BUILD.version}</dd>
    <dt>Protocol</dt><dd>{PROTOCOL_VERSION}</dd>
  </dl>;
}

/** One row per shipped component, with the exact version and full commit (D85). */
export function AboutDetails({ about }: { about: About }) {
  return <>
    <table className="about-builds">
      <caption>Installed components</caption>
      <thead><tr><th scope="col">Component</th><th scope="col">Version</th><th scope="col">Commit</th></tr></thead>
      <tbody>{components(about).map((component) => <tr key={component.name}>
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
  const { about, error: aboutError } = useAbout(), [copyError, setCopyError] = useState(""), [copied, setCopied] = useState(false), error = copyError || aboutError;
  const copy = async () => {
    if (!about) return;
    await window.moguri.copyText(aboutText(components(about), PROTOCOL_VERSION));
    setCopied(true);
  };
  return <section aria-labelledby="about-moguri-title">
    <h3 id="about-moguri-title">Moguri</h3>
    {!about && !error && <p role="status">Reading version details…</p>}
    {about && <AboutDetails about={about} />}
    {about && <div className="button-row"><button type="button" onClick={() => void copy().catch((error: unknown) => setCopyError(error instanceof Error ? error.message : "Copy failed."))}>Copy version details</button>
      <span role="status" className="fine-print">{copied ? "Copied." : ""}</span></div>}
    {about && <WhatsNewSettings version={about.desktop.version} />}
    <h3>Updates</h3>
    <UpdateActions sdk={sdk} disabled={disabled} prepareMaintenance={prepareMaintenance} />
    <p className="fine-print">Type <code>/about</code> in any chat to open this page.</p>
    {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}
  </section>;
}
