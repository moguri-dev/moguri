import { autonomyLabel, type MoguriSdk, type Session, type Snapshot } from "@moguri-dev/sdk";
import { ApprovalActions } from "./ApprovalActions.tsx";
import { ApprovalCall, approvalBoundary } from "./ApprovalCall.tsx";
import { ModelAdvice } from "./QuestionCard.tsx";

/** The exact tool call a session waits for, with the user's own decision. The chat and Inbox show the same card. */
export function ApprovalCard({ sdk, session, snapshot, reviewing, busy, run }: {
  sdk: MoguriSdk; session: Session; snapshot: Snapshot; reviewing: boolean; busy: boolean; run: (action: () => Promise<unknown>) => Promise<void>;
}) {
  const approval = session.pendingApproval;
  if (!approval) return null;
  return <section className="approval" aria-label="Tool approval"><div className="approval-body">
    <div className="approval-heading"><span className="attention-dot" /><strong>Your approval is required</strong><span>{autonomyLabel(session.controls.autonomy)}</span></div>
    {reviewing && <p className="fine-print" role="status">A separately metered decision provider is reviewing the existing exact delegation. You can override it now; your actual answer wins and cancelled usage may remain held.</p>}
    <ApprovalCall call={approval.call} snapshot={snapshot} boundary={approvalBoundary(approval.call, session.controls.env)} />
    {session.controls.env === "Local" && session.homeRoot && <p className="fine-print path">Working directory: {session.homeRoot.root}</p>}
    {approval.recommendation && approval.recommendationSource?.stepId === approval.stepId && approval.recommendationSource.callId === approval.call.id ?
      <ModelAdvice text={approval.recommendation} source={approval.recommendationSource} /> :
      session.controls.autonomy === "Guided" && <p className="fine-print">The current solver supplied no explicit recommendation. Review the exact arguments; only your decision or an existing deterministic grant can authorize this action.</p>}
    </div><ApprovalActions key={approval.id} sdk={sdk} session={session} busy={busy} run={run} />
  </section>;
}
