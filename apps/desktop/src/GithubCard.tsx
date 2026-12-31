import { useEffect, useState } from "react";
import type { GithubCard, MoguriSdk } from "@moguri-dev/sdk";
import { Alert } from "./Alert.tsx";
import { Icon } from "./Icon.tsx";
import { PullRequestMark } from "./PullRequestMark.tsx";
import { ciState, prCiIcon, pullRequestMark } from "./pr-marks.ts";
import { RecentCache } from "./recent-cache.ts";

const cards = new RecentCache<GithubCard>(50);
const FRESH_MS = 30_000;
/** One pull request or issue, read through the service. The last read stays on screen while a newer one loads. */
export function useGithubCard(sdk: MoguriSdk, url: string | null, delay = 0): { card: GithubCard | null; error: string; reload: () => void } {
  const key = JSON.stringify([sdk.profileId, url]), [state, setState] = useState<{ key: string; card: GithubCard | null; error: string }>(() => ({ key, card: cards.get(key) ?? null, error: "" }));
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (!url) return;
    const cached = cards.get(key) ?? null; setState({ key, card: cached, error: "" });
    if (cached && !round && Date.now() - Date.parse(cached.readAt) < FRESH_MS) return;
    let live = true;
    const timer = setTimeout(() => void sdk.integrations.githubCard(url).then((card) => { cards.set(key, card); if (live) setState({ key, card, error: "" }); },
      (error: unknown) => { if (live) setState({ key, card: cached, error: error instanceof Error ? error.message : "GitHub did not answer." }); }), delay);
    return () => { live = false; clearTimeout(timer); };
  }, [sdk, key, round]);
  return state.key === key ? { card: state.card, error: state.error, reload: () => setRound((value) => value + 1) } : { card: cards.get(key) ?? null, error: "", reload: () => setRound((value) => value + 1) };
}
const openInBrowser = (url: string) => void window.moguri.openExternal(url).catch((error: unknown) => console.error("The GitHub page could not be opened:", error instanceof Error ? error.message : error));
const STATE = { open: "Open", closed: "Closed", merged: "Merged" } as const;

/** The state, checks and size of one pull request or issue, with a link to it. `full` adds its description. */
export function GithubCardView({ sdk, url, full = false, delay = 0 }: { sdk: MoguriSdk; url: string; full?: boolean; delay?: number }) {
  const { card, error, reload } = useGithubCard(sdk, url, delay), checks = card?.checks ? ciState(card.checks) : null;
  const name = url.replace(/^https:\/\/github\.com\//i, "").replace(/\/(?:pull|issues)\//, "#");
  return <article className="github-card" data-full={full || undefined} aria-label={card ? `${card.kind === "pull" ? "Pull request" : "Work item"} ${name}` : name}>
    <header>{card && (card.kind === "pull" ? <PullRequestMark mark={pullRequestMark({ url, number: card.number, state: card.state, draft: card.draft ?? false, checkedAt: card.readAt, diagnostic: null, ...(card.checks ? { checks: card.checks } : {}) } as Parameters<typeof pullRequestMark>[0])} /> :
      <Icon name="Issue" />)}
      <span className="github-card-name">{name}</span>
      {full && <button type="button" className="icon-button" aria-label={`Refresh ${name}`} title="Refresh" onClick={reload}><Icon name="Refresh" /></button>}</header>
    {card ? <>
      <strong className="github-card-title">{card.title}</strong>
      <p className="github-card-facts"><span>{card.kind === "pull" && card.draft && card.state === "open" ? "Draft" : STATE[card.state]}</span>
        {checks && <span className="github-card-checks" data-pr-ci={checks.state}><Icon name={prCiIcon(checks.state)} />{checks.label}</span>}
        {card.changedFiles !== undefined && <span>{card.changedFiles} {card.changedFiles === 1 ? "file" : "files"} <span className="diff-added">+{card.additions ?? 0}</span> <span className="diff-removed">-{card.deletions ?? 0}</span></span>}
        {card.branch && <span><code>{card.branch}</code>{card.base && <> into <code>{card.base}</code></>}</span>}</p>
      {full && card.text && <p className="github-card-text">{card.text}</p>}
    </> : !error && <p className="fine-print" role="status">Reading from GitHub...</p>}
    {error && (full ? <Alert as="p" className="inline-error" role="alert">{error}</Alert> : <p className="fine-print">{card ? "This is the last state Moguri read. " : ""}{error}</p>)}
    <button type="button" className="github-card-open" onClick={() => openInBrowser(url)}><Icon name="External" />Open on GitHub</button>
  </article>;
}
