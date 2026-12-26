import type { ReactNode } from "react";
import { Icon } from "./Icon.tsx";
import { prCiIcon, type PrMark } from "./pr-marks.ts";

/** A PR's state icon with its accessible name, a warning while the state is not verified, and its CI state when one was read. */
export function PullRequestMark({ mark, label = mark.label, className = "github-state", children }: { mark: PrMark; label?: string; className?: string; children?: ReactNode }) {
  return <>
    <span className={className} data-pr-state={mark.state} data-github-state={mark.state} data-pr-verified={mark.verified} role="img" aria-label={label} title={label}>
      <Icon name={mark.icon} />{!mark.verified && <span className="pr-mark-warning" aria-hidden="true"><Icon name="Attention" /></span>}{children}</span>
    {mark.ci && mark.ciLabel && <span className="pr-ci" data-pr-ci={mark.ci} role="img" aria-label={mark.ciLabel} title={mark.ciLabel}><Icon name={prCiIcon(mark.ci)} /></span>}
  </>;
}
