import { host, hostIs, shortcutText } from "./host.ts";
import { setSearchableModels } from "./model-search.ts";
import { Fragment, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { oneChatEnabled, type PairedHost, ExternalChatFeed, isAskMoguriSession, moguriReportDraft, activeDecision, automaticApprovalsEnabled, kupoModeLabel, outcomeLabel, sessionStatusLabel, sentPromptText, sessionShortId, activeProjectWork, appearanceColors, continueWorkInput, conversationNavigation, sessionIndicatorColors, sessionPullRequestUrl, themeVariable, shortcutMatches, DraftEditor, isRecord, sessionTitle as title, type ActivityEntry, type ContinueWorkReview, type ConversationNavigationEntry, type PublicMessage, type MoguriSdk, type Command, type Project, type Session, type Snapshot, type StoredEvent, type SessionPanel, type SlashResult, type ArtifactEditorRequest } from "@moguri-dev/sdk";
import { useMoguri, useSessionActivity } from "@moguri-dev/sdk/react";
import { HISTORY_PAGE, useRecentStart } from "./recent-messages.ts";
import mascot from "../../../assets/moguri.svg";
import type { SettingsTab } from "./SettingsPanel.tsx";
import type { DesktopStartupStatus } from "./bridge.d.ts";
import type { RendererTrayAction } from "./tray-menu.ts";
import { PolicyNavigationContext, policyLocations, type PolicyFocusRequest, type PolicyTarget } from "./PolicyHint.tsx";
import { Icon } from "./Icon.tsx";
import { CopyButton } from "./CopyButton.tsx";
import { pendingWork, pendingWorkSettled } from "./pending-work.ts";
import { StatusBadge } from "./StatusBadge.tsx";
import { ApprovalCard } from "./ApprovalCard.tsx";
import { WorkspaceNavigation } from "./WorkspaceNavigation.tsx";
import { BrowserPanel, ChangesPanel, FilesPanel, HomeWriterReview, PlanPanel, SideChat } from "./SessionPanels.tsx";
import { SessionCoordinationPanel } from "./SessionCoordination.tsx";
import { InteractiveHtml } from "./InteractiveHtml.tsx";
import { CodeChangePane, LooseCodeChange } from "./CodeChangePane.tsx";
import { ChatComposer } from "./ChatComposer.tsx";
import { ConfigurationProposals } from "./EngagementPanels.tsx";
import { InboxWorkspace } from "./InboxWorkspace.tsx";
import { useAttentionWake } from "./InboxPanel.tsx";
import { readByOpeningChat, unreadAttention } from "./inbox.ts";
import { AttachmentChip } from "./ContextAttachments.tsx";
import { SandboxPanel } from "./SandboxPanel.tsx";
import { QuestionCard, questionBatch } from "./QuestionCard.tsx";
import { SessionBudgetSummary } from "./BudgetControls.tsx";
import { MyWorkFiltersSchema, RoundupFiltersSchema, autonomyLabel, envLabel, parse, type MyWorkFilters, type RoundupFilters } from "@moguri-dev/sdk";
import { ActivityRow, CurrentActivity, TurnActions } from "./ChatActivity.tsx";
import { decisionLatency, KupoDecisionWarnings } from "./KupoDecision.tsx";
import { NotificationAudio } from "./notification-audio.ts";
import { SessionGitHub } from "./SessionGitHub.tsx";
import { Tooltip } from "./Tooltip.tsx";
import { SidebarDisk } from "./VirtualDiskSettings.tsx";
import { ProfileMenu } from "./ProfileMenu.tsx";
import { OneChat } from "./OneChat.tsx";
import { HostSessionsGroup, useHosts } from "./HostSessions.tsx";
import { ClaudeSignInBanner } from "./ClaudeSignIn.tsx";
import { ContinueWorkDialog } from "./ContinueWorkDialog.tsx";
import { AddProjectMenu } from "./AddProjectMenu.tsx";
import type { WorkspaceMenuPoint } from "./WorkspaceContextMenu.tsx";
import { HandoffDialog, HandoffNotice } from "./Handoff.tsx";
import type { SessionActionOwner } from "./SessionActions.tsx";
import type { ControlDefaults, CommandClientAttachment, CommandExecution, CommandViewContext, CommandViewOutcome } from "@moguri-dev/sdk";
import { Queue } from "./QueuedPrompts.tsx";
import { useSentInput } from "./sent-input.ts";
import { sessionRepository } from "./reference-links.ts";
import { cancelledByApp } from "./cancelled.ts";
import type { LoadMedia, OpenLink, RunCommand } from "./RichMessage.tsx";
import type { TerminalCommand } from "./run-command.ts";
import { usePanelBadges } from "./PanelBadges.ts";
import { GithubCardView } from "./GithubCard.tsx";
import { chatPullRequests } from "./pr-marks.ts";
import { RepositoryCreation } from "./RepositoryCreation.tsx";
import { RepositoryProposal } from "./RepositoryProposal.tsx";
import { InstallerPreference } from "./InstallerPreference.tsx";
import { AnsweredQuestion, ConversationNavigation } from "./ConversationNavigation.tsx";
import { Alert } from "./Alert.tsx";
import { UpdateReadyPrompt } from "./UpdateReadyPrompt.tsx";
import { ExternalApprovalsInbox, ExternalSessionsGroup } from "./ExternalSessions.tsx";
import { ExternalChatView, ExternalPanel } from "./ExternalChat.tsx";
import { EXTERNAL_PANELS } from "./external-chat.ts";
import { TimelineJumps, useFollowScroll } from "./FollowScroll.tsx";
import { waitingExternal } from "./external-sessions.ts";
import { WhatsNewPage, WhatsNewPrompt } from "./WhatsNew.tsx";
import { BANNER_MS } from "./use-auto-close.ts";
import { SessionTurnTotals } from "./SessionTurnTotals.tsx";
import { AboutPopover } from "./AboutPopover.tsx";
import { PlanUsageButton } from "./PlanUsage.tsx";
import { ProjectFolderActions, type ProjectFolderAction } from "./PanelFailure.tsx";
import { GhostPrompts, ScheduledPromptsPanel } from "./ScheduledPrompts.tsx";
import { SessionWaits, WaitsPanel } from "./Waits.tsx";
import { AutomationsPanel } from "./Automations.tsx";
import { draftUnsaved, hasUnsavedWork, saveUnsavedWork, saveWithin } from "./unsaved-work.ts";
import { LimitApproachBanner } from "./LimitApproachBanner.tsx";
import { InterruptedNotice, InterruptedWorkPrompt } from "./InterruptedWork.tsx";
import { SkillsWorkspace, proposalTab, type SkillsTab } from "./SkillsWorkspace.tsx";
import { IdeasWorkspace } from "./IdeasWorkspace.tsx";
import { createStartupView, isModelDiscoveryPending, readStartupView, saveStartupView, type StartupModel, type StartupView } from "./startup-cache.ts";
import { StartupModelContext } from "./StartupModelContext.ts";
import { CommandMessage } from "./CommandMessage.tsx";
import { useAgentSignInRecheck } from "./agent-sign-in.ts";
import { MoguriReportCard } from "./MoguriReport.tsx";
import { PastPromptsDialog } from "./PastPrompts.tsx";
import { tourProject, tourSteps, type HintAction, type TourStep } from "./guide.ts";
import { startTour, useGuide } from "./guide-state.ts";
import { AskMoguriStarters } from "./AskMoguriStarters.tsx";
import { InvalidProposalNote, McpServerProposalCard, SettingChangeCard } from "./AskMoguriProposals.tsx";
import { answerParts, type McpServerProposal } from "./ask-moguri-proposals.ts";
import { SettingsLinkContext, type OpenSettingsLink, type SettingFocusRequest } from "./settings-focus.ts";
import { parseSettingsLink } from "./settings-links.ts";
import { followClock, MessageTime } from "./times.tsx";
const SettingsPanel = lazy(() => import("./SettingsPanel.tsx").then((module) => ({ default: module.SettingsPanel })));
const GuideTour = lazy(() => import("./GuideTour.tsx").then((module) => ({ default: module.GuideTour })));
const GuideHints = lazy(() => import("./GuideHints.tsx").then((module) => ({ default: module.GuideHints })));
const Onboarding = lazy(() => import("./Onboarding.tsx").then((module) => ({ default: module.Onboarding })));
const StartDialog = lazy(() => import("./StartDialog.tsx").then((module) => ({ default: module.StartDialog })));
const RichMessage = lazy(() => import("./RichMessage.tsx"));
const ProjectBoard = lazy(() => import("./ProjectBoard.tsx").then((module) => ({ default: module.ProjectBoard })));
const SessionTerminal = lazy(() => import("./SessionTerminal.tsx").then((module) => ({ default: module.SessionTerminal })));
const Dashboard = lazy(() => import("./Dashboard.tsx").then((module) => ({ default: module.Dashboard })));
type MoguriClient = MoguriSdk;

type Panel = SessionPanel;
const panels: Panel[] = ["Terminal", "Browser", "Insights", "Code change", "Files", "Plan", "Side chat", "Work item"];
const chatPanels: Panel[] = ["Terminal", "Browser", "Insights", "Plan", "Side chat"];
// A side chat never opens its own side chat, so side sessions cannot chain into each other.
const availablePanels = (session?: Session): Panel[] => (session && !session.projectId && !session.repositories ? chatPanels : panels)
  .filter((panel) => panel !== "Side chat" || session?.kind !== "side");
const panelUnavailable = (panel: Panel) => `${panel} needs a project or project group chat. Chats show Side chat, Plan, Insights, Browser and Terminal.`;
const globalPanels = ["Dashboard", "Attention"] as const;
const savedPanels: Panel[] = [...panels, ...globalPanels, "Artifacts", "Candidates", "Sandbox", "PR", "Changes"];
type GlobalView = typeof globalPanels[number] | "Automations" | "Skills" | "Ideas" | "What's new";
const isGlobalPanel = (value: Panel): value is typeof globalPanels[number] => globalPanels.some((panel) => panel === value);
const resourceSettings = (panel: Panel): SettingsTab | null => panel === "Artifacts" ? "artifacts" : panel === "Candidates" ? "candidates" : panel === "Sandbox" ? "sendbox" : null;
const globalNavigation: { view: GlobalView; icon: string }[] = [
  { view: "Dashboard", icon: "Dashboard" }, { view: "Attention", icon: "Inbox" },
  { view: "Automations", icon: "Clock" }, { view: "Skills", icon: "Skill" }, { view: "Ideas", icon: "Idea" },
];
const globalLabel = (view: GlobalView) => view === "Attention" ? "Inbox" : view === "Skills" ? "Capabilities" : view;
const number = (value: number) => new Intl.NumberFormat().format(value);
interface SidebarLayout { panel: Panel; open: boolean; maximized: boolean; leftWidth: number; rightWidth: number }
function savedLayout(): SidebarLayout {
  const defaults: SidebarLayout = { panel: "Insights", open: true, maximized: false, leftWidth: 232, rightWidth: 288 };
  try {
    const raw = localStorage.getItem("moguri.sidebar");
    if (!raw) return defaults;
    const value: unknown = JSON.parse(raw);
    const panel = isRecord(value) ? value.panel === "Global Terminal" ? "Terminal" : value.panel === "Suggestions" ? defaults.panel : savedPanels.find((panel) => panel === value.panel) : undefined;
    if (isRecord(value) && panel && typeof value.open === "boolean") {
      const width = (input: unknown, min: number, max: number, fallback: number) =>
        typeof input === "number" && Number.isFinite(input) ? Math.max(min, Math.min(max, Math.round(input))) : fallback;
      return { panel, open: value.open, maximized: value.maximized === true, leftWidth: width(value.leftWidth, 180, 400, defaults.leftWidth),
        rightWidth: width(value.rightWidth, 240, 640, value.wide === true ? 360 : defaults.rightWidth) };
    }
    console.error("Invalid sidebar preference; using the default layout.");
  } catch { console.error("Sidebar preferences are unavailable; using the default layout."); }
  return defaults;
}
function SidebarResizer({ side, value, min, max, onChange, controls }: {
  side: "left" | "right"; value: number; min: number; max: number; onChange: (width: number) => void; controls: string;
}) {
  const drag = useRef<{ pointer: number; x: number; width: number } | null>(null);
  const resize = (width: number) => onChange(Math.max(min, Math.min(max, Math.round(width))));
  return <div className={`sidebar-resizer ${side}`} role="separator" tabIndex={0} aria-orientation="vertical"
    aria-label={side === "left" ? "Resize projects sidebar" : "Resize session sidebar"} aria-controls={controls}
    aria-valuemin={min} aria-valuemax={max} aria-valuenow={value} aria-valuetext={`${value} pixels`}
    onPointerDown={(event) => {
      if (event.button !== 0) return;
      event.preventDefault(); event.currentTarget.focus(); event.currentTarget.setPointerCapture(event.pointerId);
      drag.current = { pointer: event.pointerId, x: event.clientX, width: value };
    }}
    onPointerMove={(event) => {
      const start = drag.current;
      if (start?.pointer === event.pointerId) resize(start.width + (event.clientX - start.x) * (side === "left" ? 1 : -1));
    }}
    onPointerUp={(event) => { if (drag.current?.pointer === event.pointerId) { drag.current = null; event.currentTarget.releasePointerCapture(event.pointerId); } }}
    onLostPointerCapture={() => { drag.current = null; }}
    onKeyDown={(event) => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      resize(event.key === "Home" ? min : event.key === "End" ? max :
        value + (event.key === "ArrowRight" ? 16 : -16) * (side === "left" ? 1 : -1));
    }} />;
}
type Run = (action: () => Promise<unknown>) => Promise<void>;
function waitForCommandSurface(signal: AbortSignal, applied: () => boolean): Promise<void> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const finish = (error?: unknown) => {
      observer.disconnect(); window.clearTimeout(timeout); signal.removeEventListener("abort", aborted);
      document.body.removeEventListener("toggle", check, true);
      if (error) reject(error); else resolve();
    };
    const check = () => {
      try { signal.throwIfAborted(); if (applied()) finish(); }
      catch (error) { finish(error); }
    };
    const observer = new MutationObserver(check);
    const timeout = window.setTimeout(() => finish(new Error("The original queued view did not render within 10 seconds. Its acknowledgement remains incomplete; later queued input is held.")), 10_000);
    const aborted = () => finish(signal.reason ?? new Error("The original queued UI action was cancelled before it rendered."));
    signal.addEventListener("abort", aborted, { once: true });
    document.body.addEventListener("toggle", check, true);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true });
    check();
  });
}
export interface AppProps {
  client: MoguriClient;
  startupScope?: string | null;
  startupView?: StartupView | null;
}
export function App({ client: initialClient, startupScope = null, startupView = null }: AppProps) {
  const [client, setClient] = useState(initialClient);
  const clients = useRef(new Set([initialClient]));
  /** This computer's own client. `client` differs from it only while the window works on a paired computer (D150). */
  const [localClient, setLocalClient] = useState(initialClient), [away, setAway] = useState<PairedHost | null>(null), hosts = useHosts(localClient);
  const { snapshot, status, error: connectionError, events } = useMoguri(client);
  followClock(snapshot);
  useEffect(() => { setSearchableModels(snapshot ?? null); return () => setSearchableModels(null); }, [snapshot]);
  useAgentSignInRecheck(client);
  const restoredSession = startupView && startupView.storeId === initialClient.connection.storeId && startupView.profileId === initialClient.profileId ?
    initialClient.getState().snapshot?.sessions.find((session) => session.id === startupView.session?.id) : undefined;
  const [selectedId, setSelectedId] = useState<string | null>(restoredSession?.id ?? null);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [archived, setArchived] = useState(restoredSession?.status === "archived");
  const presentation = useRef(startupView), presentationSignature = useRef("");
  const [cachedModels, setCachedModels] = useState<{ storeId: string | undefined; profileId: string; models: readonly StartupModel[] }>({
    storeId: initialClient.connection.storeId, profileId: initialClient.profileId, models: startupView?.models ?? [],
  });
  const [layout] = useState(savedLayout);
  const [panel, setPanel] = useState<Panel>(isGlobalPanel(layout.panel) || resourceSettings(layout.panel) ? "Insights" : layout.panel === "PR" || layout.panel === "Changes" ? "Code change" : layout.panel);
  const [globalView, setGlobalView] = useState<GlobalView | null>(isGlobalPanel(layout.panel) ? layout.panel : null);
  // The external Claude Code session shown in the main pane (D127). It is a surface like Settings: opening anything else leaves it.
  const [externalId, setExternalId] = useState<string | null>(null);
  const [skillsTab, setSkillsTab] = useState<SkillsTab>("Skills");
  const [inboxItemId, setInboxItemId] = useState<string | null>(null), [inboxFilters, setInboxFilters] = useState<MyWorkFilters | undefined>();
  const [roundupFilters, setRoundupFilters] = useState<RoundupFilters | undefined>();
  const [panelOpen, setPanelOpen] = useState(layout.open);
  const [panelMaximized, setPanelMaximized] = useState(layout.maximized);
  const [leftWidth, setLeftWidth] = useState(layout.leftWidth), [rightWidth, setRightWidth] = useState(layout.rightWidth);
  const [viewportWidth, setViewportWidth] = useState(window.innerWidth);
  const [panelTooltip, setPanelTooltip] = useState<{ panel: Panel; top: number } | null>(null), panelTooltipTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const showPanelTooltip = (value: { panel: Panel; top: number }) => { clearTimeout(panelTooltipTimer.current); setPanelTooltip(value); };
  // The card in it has a link, so the pointer gets a moment to move there.
  const leavePanelTooltip = () => { clearTimeout(panelTooltipTimer.current); panelTooltipTimer.current = setTimeout(() => setPanelTooltip(null), 200); };
  const [palette, setPalette] = useState(false);
  const [startOpen, setStartOpen] = useState(false), [startView, setStartView] = useState<{ mode: "choose" | "import" | "clone"; addOnly: boolean }>({ mode: "choose", addOnly: false });
  const [addProjectAt, setAddProjectAt] = useState<WorkspaceMenuPoint | null>(null);
  const [navOpen, setNavOpen] = useState(false);
  const [notice, updateNotice] = useState<{ text: string; info: boolean } | null>(null);
  const setNotice = useCallback((text: string | null, info = false) => updateNotice(text ? { text, info } : null), []);
  useEffect(() => {
    if (!notice?.info) return;
    const timer = setTimeout(() => updateNotice((current) => current === notice ? null : current), BANNER_MS);
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    let current = true;
    if (!client.getState().snapshot?.provider.login) void client.models.refresh().catch((error: unknown) => {
      const message = error instanceof Error ? error.message : "The current profile's model availability could not be refreshed.";
      console.error("Startup model refresh failed:", message);
      if (current) setNotice(`${message} Inspect Providers settings; no sign-in, inference or substitute model was started.`);
    });
    return () => { current = false; };
  }, [client, setNotice]);
  useEffect(() => {
    const failed = (error: unknown) => setNotice(error instanceof Error ? error.message : "Notification audio failed. No alternate sound was substituted.");
    const audio = new NotificationAudio(failed);
    const stopAudio = window.moguri.onAudioStop(() => { void audio.close().catch(failed); });
    const stopErrors = window.moguri.onNativeError((profileId, message) => { if (profileId === client.profileId) setNotice(message); });
    const stopSounds = window.moguri.onNotificationAudio((profileId, sound) => { if (profileId === client.profileId) void audio.play(sound).catch(failed); });
    return () => { stopAudio(); stopErrors(); stopSounds(); void audio.close().catch(failed); };
  }, [client, setNotice]);
  const [busy, setBusy] = useState(false);
  const pendingRuns = useRef(0);
  const [settingsTab, setSettingsTab] = useState<SettingsTab | null>(resourceSettings(layout.panel));
  const [policyFocus, setPolicyFocus] = useState<PolicyFocusRequest | null>(null);
  const [settingFocus, setSettingFocus] = useState<SettingFocusRequest | null>(null);
  const [mcpProposal, setMcpProposal] = useState<{ id: string; server: McpServerProposal } | null>(null);
  const [settingsUnsaved, setSettingsUnsaved] = useState(false);
  const settingsUnsavedRef = useRef(false);
  const reportSettingsUnsaved = useCallback((unsaved: boolean) => { settingsUnsavedRef.current = unsaved; setSettingsUnsaved(unsaved); }, []);
  const [boardOpen, setBoardOpen] = useState(false);
  // Getting started (D54) opens once per profile until finished or skipped, and again whenever Settings restarts it.
  const [onboardingOpen, setOnboardingOpen] = useState(false), onboardingChecked = useRef<string | null>(null), onboardProfile = useRef<string | null>(null);
  // The tour and its hints (D110). Hidden test windows stay quiet unless the test asks for them, like Getting started.
  const guide = useGuide(client.profileId), tour = guide.tour?.status === "active" && guide.level && !onboardingOpen ? { level: guide.level, step: guide.tour.step, projectId: guide.tour.projectId } : null;
  const tourTask = tour ? tourSteps(tour.level).find((step) => step.id === tour.step)?.task : undefined, draftedByTour = useRef(new Set<string>());
  const [settingsProjectId, setSettingsProjectId] = useState<string | null>(null);
  const [panelDirty, setPanelDirty] = useState(false);
  const panelDirtyRef = useRef(false);
  const reportPanelDirty = useCallback((dirty: boolean) => { panelDirtyRef.current = dirty; setPanelDirty(dirty); }, []);
  const questionDirty = useRef(false);
  const questionDirtyChanged = useCallback((dirty: boolean) => { questionDirty.current = dirty; }, []);
  const [nativeModal, setNativeModal] = useState(false);
  const [composerMenuOpen, setComposerMenuOpen] = useState(false);
  const [terminalDismiss, setTerminalDismiss] = useState<{ action: () => void; cancel?: () => void } | null>(null);
  const [terminalIntent, setTerminalIntent] = useState<{ panel: Panel; sessionId: string | null; ownership?: "agent" } | null>(null);
  const [terminalCommand, setTerminalCommand] = useState<TerminalCommand | null>(null);
  const [sideSessionId, setSideSessionId] = useState<string | null>(null);
  const [continueChoice, setContinueChoice] = useState<{ review: ContinueWorkReview; editor: DraftEditor;
    queued?: { context: CommandViewContext; settle(outcome: CommandViewOutcome): void } } | null>(null);
  const [sessionActionRequest, setSessionActionRequest] = useState<{ sessionId: string; action: "archive" | "delete"; nonce: number; owner?: SessionActionOwner } | null>(null);
  const sessionActionRequestNonce = useRef(0);
  const [projectActionRequest, setProjectActionRequest] = useState<{ projectId: string; action: "relocate" | "remove-project"; nonce: number } | null>(null);
  const projectActionRequestNonce = useRef(0);
  const requestProjectAction = useCallback<ProjectFolderAction>((projectId, action) => {
    setNavOpen(true); setProjectActionRequest({ projectId, action, nonce: ++projectActionRequestNonce.current });
  }, []);
  const [pastPrompts, setPastPrompts] = useState<{ sessionId: string | null; allProjects: boolean } | null>(null);
  const [artifactRequest, setArtifactRequest] = useState<ArtifactEditorRequest | null>(null);
  const switchingProfile = useRef(false);
  const [profilePending, setProfilePending] = useState(false);
  /** One chat mode replaces the sidebar, panels and chat. Settings and Getting started still open. */
  const single = Boolean(snapshot && !away && oneChatEnabled(snapshot)), singleShown = single && !settingsTab && !onboardingOpen;
  const panelVisible = panelOpen && !settingsTab && !boardOpen && !globalView && !single;
  const panelExpanded = panelVisible && panelMaximized;
  const leftMax = Math.max(180, Math.min(400, viewportWidth - 44 - 340 - (panelVisible ? 240 : 0)));
  const navWidth = Math.min(leftWidth, leftMax);
  const rightMax = Math.max(240, Math.min(640, viewportWidth - 44 - 340 - navWidth));
  const contextWidth = Math.min(rightWidth, rightMax);
  const shellStyle: CSSProperties & { "--nav-width": string; "--context-width": string } = {
    "--nav-width": `${navWidth}px`, "--context-width": `${contextWidth}px`,
  };
  const editors = useRef(new Map<string, DraftEditor>());
  useEffect(() => {
    const resize = () => { setViewportWidth(window.innerWidth); setPanelTooltip(null); };
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  useEffect(() => () => { for (const editor of editors.current.values()) editor.dispose(); for (const client of clients.current) client.disconnect(); }, []);
  useEffect(() => {
    if (snapshot) for (const [id, editor] of editors.current) if (!snapshot.sessions.some((session) => session.id === id)) { editor.dispose(); editors.current.delete(id); }
  }, [snapshot]);
  useEffect(() => {
    if (!snapshot || onboardingChecked.current === client.profileId) return;
    onboardingChecked.current = client.profileId;
    const created = onboardProfile.current === client.profileId;
    if (created) onboardProfile.current = null;
    if ((window.moguri.automaticOnboarding || created) && !snapshot.settings.values.onboarding) setOnboardingOpen(true);
  }, [snapshot, client.profileId]);
  const session = snapshot?.sessions.find((session) => session.id === selectedId);
  const externalFeed = useMemo(() => externalId ? new ExternalChatFeed(externalId, (page) => client.external.chat(externalId, page)) : null, [client, externalId]);
  const sessionPanels = externalId ? EXTERNAL_PANELS : availablePanels(session), shownPanel = sessionPanels.includes(panel) ? panel : "Insights";
  // A Run request lives only while its chat's Terminal stays shown; hiding it or leaving the chat discards it unrun.
  useEffect(() => {
    if (terminalCommand && (!panelVisible || shownPanel !== "Terminal" || session?.id !== terminalCommand.sessionId)) setTerminalCommand(null);
  }, [terminalCommand, panelVisible, shownPanel, session?.id]);
  /** The pull requests or the issue a rail button stands for, newest first. */
  const panelLinks = (item: Panel): string[] => !snapshot || externalId || !session || panelOpen && panel === item ? [] : item === "Code change" ? chatPullRequests(session, snapshot).slice(-3).reverse() :
    item === "Work item" && session.workItemUrl && /^https:\/\/github\.com\/[^/]+\/[^/]+\/issues\/\d+$/i.test(session.workItemUrl) ? [session.workItemUrl] : [];
  const panelBadges = usePanelBadges(client, externalId ? undefined : session, snapshot);
  const activeWorkspace = snapshot?.managedWorkspaces.find((workspace) => workspace.id === session?.workspaceId);
  /** D112: a group chat's member worktrees being prepared for the next prompt, shown in the chat rather than navigation. */
  const groupWorkspaces = session?.groupRoot ? snapshot?.managedWorkspaces.filter((workspace) => workspace.group?.sessionId === session.id) ?? [] : [];
  const groupPreparation = groupWorkspaces.some((workspace) => workspace.status === "creating") ? groupWorkspaces
    .filter((workspace) => !session?.repositories?.some((binding) => binding.workspaceId === workspace.id))
    .map((workspace) => `${snapshot?.projects.find((project) => project.id === workspace.projectId)?.name ?? workspace.group!.folder} ${workspace.status === "creating" ? "preparing" : workspace.status}`)
    .join(", ") : "";
  const pendingQuestion = snapshot?.questions.find((question) => question.id === session?.pendingQuestionId && question.status === "open");
  const decisionReview = snapshot?.decisions.find((record) => record.sessionId === session?.id && record.turnId === session?.turnId && activeDecision(record));
  const displayProjectId = boardOpen ? projectId : session ? session.projectId : projectId;
  const project = snapshot?.projects.find((project) => project.id === displayProjectId);
  const connectedPr = session && snapshot ? sessionPullRequestUrl(session, snapshot) : null;
  const continuedWork = snapshot?.projectWorkRuns.findLast((work) => work.originSessionId === session?.id);
  const editorFor = useCallback((target: Session) => {
    let value = editors.current.get(target.id);
    if (!value) { value = new DraftEditor(client, target.id, target.draft); editors.current.set(target.id, value); }
    return value;
  }, [client]);
  const editor = useMemo(() => session ? editorFor(session) : null, [editorFor, session?.id]);
  useEffect(() => {
    if (!startupScope || status !== "connected" || !snapshot || !client.connection.storeId) return;
    try {
      const previous = presentation.current?.profileId === client.profileId && presentation.current.storeId === client.connection.storeId ?
        presentation.current : readStartupView(localStorage, startupScope, client.profileId);
      const next = createStartupView(startupScope, client.connection.storeId, snapshot, selectedId, previous);
      const signature = JSON.stringify(next);
      if (presentationSignature.current === signature) return;
      saveStartupView(localStorage, next);
      presentation.current = next; presentationSignature.current = signature;
      setCachedModels((previous) => previous.storeId === next.storeId && previous.profileId === next.profileId &&
        JSON.stringify(previous.models) === JSON.stringify(next.models) ? previous : { storeId: next.storeId, profileId: next.profileId, models: next.models });
    } catch (error) {
      console.error("Moguri could not retain its startup presentation:", error instanceof Error ? error.message : "cache unavailable");
      updateNotice((previous) => previous ?? { text: "The last-view cache is unavailable. Live data and drafts are still owned by the service.", info: true });
    }
  }, [startupScope, snapshot, status, client, selectedId]);
  useEffect(() => {
    if (snapshot && !(selectedId && snapshot.sessions.some((session) => session.id === selectedId))) {
      // Only Kanban or archived chats may remain: show the empty state. Nothing creates a chat the user did not ask for.
      const target = snapshot.sessions.find((session) => session.status !== "archived" && session.purpose !== "kanban");
      if (target || selectedId) { setSelectedId(target?.id ?? null); setProjectId(target?.projectId ?? null); }
    }
    if (snapshot) for (const [id, editor] of editors.current) if (!snapshot.sessions.some((session) => session.id === id)) { editor.dispose(); editors.current.delete(id); }
  }, [snapshot, selectedId]);
  useEffect(() => { if (session && editor) editor.receive(session.draft); }, [session?.draft.revision, editor]);
  useEffect(() => {
    const preference = snapshot?.settings.values.appearance ?? { theme: "dark" };
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const mode = preference.theme === "system" ? media.matches ? "dark" : "light" : preference.theme;
      document.documentElement.dataset.theme = mode;
      const colors = appearanceColors(preference, mode);
      for (const [key, color] of Object.entries(colors)) document.documentElement.style.setProperty(themeVariable(key), color);
      for (const [suffix, background] of [["", colors.sidebar], ["-hover", colors.hover], ["-selected", colors.selected]] as const) {
        for (const [key, color] of Object.entries(sessionIndicatorColors(background))) document.documentElement.style.setProperty(`--session-${key}${suffix}`, color);
      }
    };
    apply(); media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [JSON.stringify(snapshot?.settings.values.appearance)]);
  const closingSave = useRef<Promise<void> | null>(null), settledForClose = useRef(false);
  useEffect(() => {
    const pendingDrafts = () => hasUnsavedWork() || [...editors.current.values()].some(draftUnsaved);
    // Drafts and queued-prompt edits are saved before closing instead of asking (D51); explicit-save edits still ask.
    // Requests in flight settle first, and an edit flag gets one settle pass before it can refuse the close: a panel's flag reaches
    // this component through effect renders, so it can still read dirty just after a save. The retried close then asks only about
    // edits that are still unsaved. A timer, not an animation frame, because hidden windows may pause frames.
    // Saving also never starts inside the event itself: no image loads while it is dispatched, so a drawing couldn't be flattened.
    const settle = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
    const saveDrafts = async (settling: boolean) => {
      await saveWithin(pendingWorkSettled().then(() => settle(settling ? 250 : 0)).then(() => saveUnsavedWork(editors.current.values())));
      if (pendingDrafts()) throw new Error("A draft changed or conflicts with another client while saving.");
    };
    const beforeUnload = (event: BeforeUnloadEvent) => {
      const edits = panelDirtyRef.current || settingsUnsavedRef.current || profilePending;
      const settling = pendingWork() || edits && !settledForClose.current;
      if (!settling && edits) {
        settledForClose.current = false;
        event.preventDefault(); event.returnValue = ""; window.moguri?.unloadBlocked("edits"); return;
      }
      if (!settling && !pendingDrafts()) { settledForClose.current = false; return; }
      settledForClose.current = settling;
      event.preventDefault(); event.returnValue = "";
      window.moguri?.unloadBlocked("drafts");
      closingSave.current ??= saveDrafts(settling).then(() => window.moguri?.draftsSettled({ ok: true }),
        (error: unknown) => window.moguri?.draftsSettled({ ok: false, error: error instanceof Error ? error.message : "The draft could not be saved." }))
        .finally(() => { closingSave.current = null; });
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [panelDirty, settingsUnsaved, profilePending]);
  useEffect(() => {
    try { localStorage.setItem("moguri.sidebar", JSON.stringify({ panel, open: panelOpen, maximized: panelMaximized, leftWidth, rightWidth })); }
    catch { setNotice("Sidebar preferences could not be saved. Session state is still owned by the service."); }
  }, [panel, panelOpen, panelMaximized, leftWidth, rightWidth]);
  useEffect(() => { if (!panelOpen) setPanelMaximized(false); }, [panelOpen]);
  const run: Run = async (action) => {
    setNotice(null); pendingRuns.current++; setBusy(true);
    // A request the app cancelled itself (the user moved on) is not a failure to report.
    try { await action(); } catch (error) { if (!cancelledByApp(error)) setNotice(error instanceof Error ? error.message : "The operation failed. Your draft is preserved."); }
    finally { pendingRuns.current--; setBusy(pendingRuns.current > 0); }
  };
  const command = (command: Command) => run(() => client.command(command));
  const canChangePanel = () => {
    if (switchingProfile.current) { setNotice("A profile switch is in progress. Existing work stays in its original profile."); return false; }
    if (!settingsUnsaved && !panelDirtyRef.current) return true;
    setNotice("Save your edit or reload committed values before navigating. Your edit is preserved.");
    return false;
  };
  const canNavigate = () => {
    if (questionDirty.current) { setNotice("Send or cancel your custom answer before switching away. It has not been sent."); return false; }
    return canChangePanel();
  };
  const leaveSettings = () => { if (!canNavigate()) return false; setSettingsTab(null); setPolicyFocus(null); setSettingFocus(null); setMcpProposal(null); return true; };
  const leaveSurface = () => { if (!leaveSettings()) return false; setBoardOpen(false); setGlobalView(null); setExternalId(null); return true; };
  const openExternal = (id: string) => { if (!canNavigate()) return; beforeHidingTerminal(() => { if (!leaveSurface()) return; setExternalId(id); setNavOpen(false); }); };
  const beforeHidingTerminal = (action: () => void, cancel?: () => void) => {
    if (terminalDismiss) { cancel?.(); return; }
    const visible = !settingsTab && !boardOpen && !globalView && !externalId && panelOpen && panel === "Terminal";
    const running = snapshot?.terminals.some((terminal) => terminal.sessionId === session?.id && !["closed", "failed", "acknowledged"].includes(terminal.status));
    if (visible && running && snapshot?.settings.values.interactions.confirmTerminalClose !== false) { setTerminalDismiss({ action, cancel }); return; }
    action();
  };
  const confirmTerminalNavigation = () => new Promise<boolean>((resolve) => beforeHidingTerminal(() => resolve(true), () => resolve(false)));
  const terminalOpeningHandled = (opening: typeof terminalIntent) => setTerminalIntent((intent) => intent === opening ? null : intent);
  const openSettings = (tab: SettingsTab, target?: PolicyTarget, prepare?: () => void) => { if (!canNavigate()) return; beforeHidingTerminal(() => {
    if (!settingsTab && tab !== "project") setSettingsProjectId(session ? session.projectId : projectId);
    setSettingFocus(null); prepare?.(); setBoardOpen(false); setGlobalView(null); setExternalId(null); setSettingsTab(tab); setPolicyFocus(target ? { target, id: crypto.randomUUID() } : null);
  }); };
  /** Follows a `#settings/...` link from a chat (D94). It only navigates; the unsaved-edit and terminal guards of `openSettings` apply. */
  const openSettingsLink: OpenSettingsLink = (href, target) => {
    const link = parseSettingsLink(href);
    if (!link) return;
    openSettings(link.section, undefined, () => {
      const id = crypto.randomUUID();
      setSettingFocus({ id, section: link.section, setting: link.setting, ...(link.unknownSection === undefined ? {} : { unknownSection: link.unknownSection }), ...(target?.item ? { item: target.item } : {}) });
      if (target?.projectId) setSettingsProjectId(target.projectId);
      if (target?.mcp) setMcpProposal({ id, server: target.mcp });
    });
  };
  const openPolicy = (target: PolicyTarget, prepare?: () => void) => openSettings(policyLocations[target].tab, target, prepare);
  const settingsMenu = useRef(openSettings); settingsMenu.current = openSettings;
  useEffect(() => window.moguri.onOpenSettings(() => settingsMenu.current("general")), [client]);
  useEffect(() => window.moguri.onUpdateAvailable((_id, version) => setNotice(`Moguri ${version} is verified and staged. Open Settings / General to review installation and restart. Nothing has been replaced.`, true)), [setNotice]);
  const openBoard = () => { if (!canNavigate()) return; if (boardOpen) { setBoardOpen(false); return; } if (project) void openKanban(project.id); };
  const openGlobal = (view: GlobalView, toggle = false) => {
    if (!canNavigate()) return;
    if (!toggle && globalView === view) return;
    beforeHidingTerminal(() => {
      if (toggle && globalView === view) { setGlobalView(null); return; }
      setSettingsTab(null); setBoardOpen(false); setExternalId(null); setGlobalView(view); setNavOpen(false);
    });
  };
  const openSkills = (tab: SkillsTab) => { setSkillsTab(tab); openGlobal("Skills"); };
  const selectMainSession = (id: string, projectId: string | null, ownership?: "agent") => {
    if (panelOpen && panel === "Terminal" && (selectedId !== id || globalView !== null || boardOpen || settingsTab !== null)) {
      setTerminalIntent({ panel: "Terminal", sessionId: id, ownership });
    }
    setSelectedId(id); setProjectId(projectId); setOnboardingOpen(false);
  };
  const chooseSession = (id: string, ownership?: "agent", withPanel?: Panel) => run(async () => {
    if (!canNavigate() || (globalView || id !== session?.id) && !await confirmTerminalNavigation()) return;
    if (!leaveSurface()) return;
    // The switch never waits for the service: an unsaved draft stays in its own chat's editor, which saves it now or after reconnecting.
    void editor?.flush().catch((error: unknown) => console.error("The previous chat's draft will be saved after reconnecting:", error instanceof Error ? error.message : error));
    const target = client.getState().snapshot?.sessions.find((session) => session.id === id);
    if (!target) throw new Error("This session was removed.");
    selectMainSession(id, target.projectId, ownership); setBoardOpen(target.purpose === "kanban"); setNavOpen(false); setSideSessionId(null);
    if (withPanel) { setTerminalIntent(null); setPanel(withPanel); setPanelOpen(true); }
  });
  // Opening a chat marks it read and clears its attention once the service is reachable, without blocking or failing the switch.
  const markingRead = useRef<string | null>(null);
  useEffect(() => { markingRead.current = null; }, [selectedId, globalView]);
  useEffect(() => {
    if (status !== "connected") { markingRead.current = null; return; }
    // Behind Inbox or another page the chat is not on screen, so nothing in it was read and an entry marked unread stays unread.
    if (!snapshot || !selectedId || globalView || externalId || markingRead.current === selectedId) return;
    const target = snapshot.sessions.find((entry) => entry.id === selectedId);
    const attention = snapshot.attention.filter((entry) => entry.sessionId === selectedId && readByOpeningChat(entry)).map((entry) => entry.id);
    if (!target || !target.unread && !attention.length) return;
    markingRead.current = selectedId;
    void (async () => {
      if (target.unread) await client.sessions.organize(selectedId, { unread: false });
      if (attention.length) await client.attention.acknowledge(attention.slice(-100));
    })().catch((error: unknown) => console.error("Marking the chat as read failed; it is retried after the next reconnect:", error instanceof Error ? error.message : error));
  }, [client, status, snapshot, selectedId, globalView, externalId]);
  useAttentionWake(snapshot?.attention);
  const openKanban = (id: string) => run(async () => {
    if (!canNavigate() || !await confirmTerminalNavigation()) return;
    await editor?.flush();
    const opened = await client.kanban.open(id);
    if (!opened.id) throw new Error("The project's Kanban chat was not acknowledged.");
    if (!leaveSurface()) return;
    selectMainSession(opened.id, id); setBoardOpen(true); setArchived(false); setNavOpen(false); setSideSessionId(null);
  });
  const openSessionList = (toggleArchived: boolean) => {
    if (!canNavigate()) return;
    const navigate = () => { if (leaveSurface()) setArchived((value) => toggleArchived ? !value : false); };
    if (globalView) beforeHidingTerminal(navigate); else navigate();
  };
  const openProfile = (id: string, targetSessionId?: string) => switchClient(() => localClient.profiles.open(id), null, targetSessionId);
  const openHost = (target: PairedHost | null, sessionId?: string) => target ? switchClient(() => localClient.hosts.connect(target), target, sessionId) : openProfile(localClient.profileId, sessionId);
  const switchClient = async (open: () => Promise<MoguriSdk>, target: PairedHost | null, targetSessionId?: string) => {
    if (!canNavigate() || nativeModal || terminalDismiss || palette || composerMenuOpen) throw new Error("Save/discard local edits and close menus or dialogs before switching profiles.");
    if (snapshot?.jobs.some((job) => ["voice.record", "voice.capture"].includes(job.kind) && job.status === "running")) throw new Error("Stop owned dictation before switching profiles. Audio is not moved to another profile.");
    if (!await confirmTerminalNavigation()) return;
    switchingProfile.current = true; setBusy(true); setProfilePending(true);
    let next: MoguriSdk | undefined;
    try {
      // Disposing an editor drops what it is still attaching, so everything that can finish is saved first. The whole window is inert
      // meanwhile, so a stalled attachment ends the switch and can then be cancelled.
      await saveWithin(saveUnsavedWork(editors.current.values())).catch((error: unknown) => {
        throw new Error(`The profile was not switched. ${error instanceof Error ? error.message : "Your work could not be saved."} Wait for attachments or cancel them, then switch again.`);
      });
      next = await open();
      if (targetSessionId && !next.getState().snapshot?.sessions.some((session) => session.id === targetSessionId)) throw new Error("That chat was deleted.");
      if (!target) await window.moguri.profile(next.profileId);
      for (const editor of editors.current.values()) editor.dispose(); editors.current.clear();
      for (const previous of target ? [client] : [client, localClient]) if (previous !== localClient || !target) { previous.disconnect(); clients.current.delete(previous); }
      clients.current.add(next); setClient(next); setAway(target); if (!target) setLocalClient(next);
      let remembered: StartupView | null = null;
      if (startupScope && next.connection.storeId) {
        try {
          const cached = readStartupView(localStorage, startupScope, next.profileId);
          if (cached?.storeId === next.connection.storeId) remembered = cached;
        } catch (error) { console.error("The selected profile's startup view is unavailable:", error instanceof Error ? error.message : "cache invalid"); }
      }
      const restored = next.getState().snapshot?.sessions.find((session) => session.id === (targetSessionId ?? remembered?.session?.id));
      setSelectedId(restored?.id ?? null); setProjectId(null); setSettingsProjectId(null); setArchived(restored?.status === "archived"); setSettingsTab(null); setPolicyFocus(null); setBoardOpen(false); setGlobalView(null); setSideSessionId(null); setTerminalIntent(null);
      setPalette(false); setArtifactRequest(null); setSessionActionRequest(null); setNotice(null);
      setInboxItemId(null); setInboxFilters(undefined); setRoundupFilters(undefined);
      return next;
    } catch (error) { next?.disconnect(); throw error; }
    finally { switchingProfile.current = false; setBusy(false); setProfilePending(false); }
  };
  // Two computers can name a profile the same, so what this computer reports never matches while the window shows another one.
  const homeProfile = away ? null : client.profileId;
  useEffect(() => window.moguri.onNavigateSession((id, profileId) => {
    if (profileId === homeProfile) void chooseSession(id);
    else void openProfile(profileId, id).catch((error: unknown) => setNotice(error instanceof Error ? error.message : "Notification profile could not be opened."));
  }), [chooseSession, homeProfile]);
  const openInbox = (id: string) => {
    if (!canNavigate()) return;
    setInboxItemId(id); setInboxFilters({ itemId: id, state: "all" }); openGlobal("Dashboard");
  };
  useEffect(() => window.moguri.onNavigateWork((id, profileId) => {
    void (async () => {
      if (profileId !== homeProfile) {
        const target = await openProfile(profileId);
        if (!target || target.profileId !== profileId) return;
        setInboxItemId(id); setInboxFilters({ itemId: id, state: "all" }); setGlobalView("Dashboard");
      } else openInbox(id);
    })().catch((error: unknown) => setNotice(error instanceof Error ? error.message : "The exact notification profile/item could not be opened."));
  }), [homeProfile, openProfile]);
  const trayAction = useRef<(action: RendererTrayAction, profileId: string) => void>(() => {});
  trayAction.current = (action, profileId) => {
    if (profileId !== homeProfile) { setNotice(`That ${host.trayAdjective} action belongs to another profile. Switch to it first; nothing was changed.`); return; }
    if (action.kind === "new-chat") void run(() => startSession(null));
    else if (action.kind === "new-session") {
      if (!snapshot?.projects.some((project) => project.id === action.projectId)) setNotice("That project is no longer available. No session was created.");
      else void run(() => startSession(action.projectId));
    } else if (action.kind === "new-project") showStart("import");
    else setSessionActionRequest({ sessionId: action.sessionId, action: "archive", nonce: ++sessionActionRequestNonce.current });
  };
  useEffect(() => {
    const off = window.moguri.onTrayAction((action, profileId) => trayAction.current(action, profileId));
    void window.moguri.takeTrayAction().then((pending) => { if (pending) trayAction.current(pending.action, pending.profileId); })
      .catch((error: unknown) => console.error("Pending menu-bar action could not be read:", error instanceof Error ? error.message : "tray"));
    return off;
  }, []);
  useEffect(() => window.moguri.onNavigateProposal((kind, profileId) => {
    void (async () => {
      if (profileId === homeProfile && !canNavigate()) return;
      const target = profileId === homeProfile ? client : await openProfile(profileId);
      if (!target || target.profileId !== profileId) return;
      if (target === client) openSkills(proposalTab(kind));
      else { setSkillsTab(proposalTab(kind)); setGlobalView("Skills"); }
    })().catch((error: unknown) => setNotice(error instanceof Error ? error.message : "The proposal could not be opened for that profile."));
  }), [homeProfile, openProfile]);
  useEffect(() => window.moguri.onNavigateInbox((id, profileId) => {
    void (async () => {
      if (profileId === homeProfile && !canNavigate()) return;
      const target = profileId === homeProfile ? client : await openProfile(profileId);
      if (!target || target.profileId !== profileId) return;
      const entry = target.getState().snapshot?.attention.find((value) => value.id === id && (value.reason === "script-review" || value.reason === "tool-suggestion" || value.reason === "automation"));
      if (!entry) throw new Error("The original notification is unavailable in this profile. No different review was opened.");
      if (entry.reason === "tool-suggestion") {
        setSkillsTab("Tools");
        if (target === client) openGlobal("Skills");
        else { setGlobalView("Skills"); }
        return;
      }
      if (target === client) openGlobal("Attention", true);
      else { setGlobalView("Attention"); }
    })().catch((error: unknown) => setNotice(error instanceof Error ? error.message : "The original script notification could not be opened."));
  }), [client, openProfile]);
  const chooseProject = (id: string | null) => {
    if (!canNavigate()) return;
    if (boardOpen && id === projectId) { setBoardOpen(false); return; }
    const target = snapshot?.sessions.find((session) => session.projectId === id && session.status !== "archived");
    const navigate = () => {
      setProjectId(id);
      if (boardOpen || !target) return;
      if (globalView || settingsTab) setSelectedId(target.id);
      else selectMainSession(target.id, target.projectId);
    };
    if (!globalView && !boardOpen && target && target.id !== session?.id) beforeHidingTerminal(navigate); else navigate();
  };
  const projectSettings = (id: string) => { if (!canNavigate()) return; if (settingsTab === "project" && settingsProjectId === id) { leaveSettings(); return; } setSettingsProjectId(id); openSettings("project"); };
  const projectTerminal = (id: string) => {
    if (!canNavigate()) return;
    beforeHidingTerminal(() => void run(async () => {
      await editor?.flush();
      const state = client.getState().snapshot;
      if (!state?.projects.some((project) => project.id === id)) throw new Error("This project was removed. No terminal or hidden chat was created.");
      const target = state.sessions.find((value) => value.id === selectedId && value.projectId === id && value.status !== "archived" && value.kind !== "subagent") ??
        state.sessions.find((value) => value.projectId === id && value.status !== "archived" && value.kind !== "subagent");
      if (!target) throw new Error("Create or select a session in this project first. No global terminal or hidden chat was created.");
      if (!leaveSurface()) return;
      selectMainSession(target.id, target.projectId); setPanel("Terminal"); setPanelOpen(true); setTerminalIntent({ panel: "Terminal", sessionId: target.id });
    }));
  };
  const hidePanel = () => {
    if (!canChangePanel()) return;
    beforeHidingTerminal(() => {
      setPanelOpen(false);
      document.querySelector<HTMLButtonElement>(`[data-sidebar-panel="${shownPanel}"]`)?.focus();
    });
  };
  const showPanel = (next: Panel, ownership?: "agent") => run(async () => {
    if (next === "PR" || next === "Changes") next = "Code change";
    const settings = resourceSettings(next);
    if (settings) { openSettings(settings); return; }
    if (isGlobalPanel(next)) { openGlobal(next); return; }
    if (!sessionPanels.includes(next)) throw new Error(panelUnavailable(next));
    if (!canNavigate() || panelVisible && shownPanel === next && !ownership) return;
    beforeHidingTerminal(() => {
      if (!externalId && !leaveSurface()) return;
      if (next === "Terminal") setTerminalIntent({ panel: next, sessionId: session?.id ?? null, ownership });
      setPanel(next); setPanelOpen(true);
    });
  });
  const openSessionPanel = async (next: Panel) => {
    const target = next === "PR" || next === "Changes" ? "Code change" : next;
    if (!isGlobalPanel(target) && !resourceSettings(target) && !sessionPanels.includes(target)) throw new Error(panelUnavailable(target));
    await showPanel(target);
  };
  /** Saves every draft before whole-store maintenance such as installing an update and restarting. */
  const prepareMaintenance = async () => {
    if (panelDirty || switchingProfile.current) throw new Error("Finish the actual panel edit or profile switch before whole-store maintenance.");
    await saveUnsavedWork(editors.current.values());
    if (hasUnsavedWork() || [...editors.current.values()].some(draftUnsaved)) throw new Error("A saved draft is still pending. No application restart was requested.");
  };
  // Settings checks its own edits before it restarts anything; the logo and the update prompt can't see them.
  const prepareRestart = async () => {
    if (settingsUnsavedRef.current || profilePending) throw new Error("Save or reload your open Settings changes first. Moguri was not restarted.");
    await prepareMaintenance();
  };
  const applySlash = async (result: SlashResult) => {
    if (result.kind === "github-view") throw new Error("This retained GitHub picker belongs to its actual TUI binding, not a replacement desktop view.");
    if (result.kind === "client-view") {
      if (result.name === "sessions") { openSessionList(false); return; }
      if (result.name === "session") { if (!leaveSurface()) throw new Error("Save or reload the current edit before returning to the original conversation."); return; }
      if (result.name === "work-items") { await openSessionPanel("Work item"); return; }
      if (result.name === "code-requests") { await openSessionPanel("Code change"); return; }
      if (result.name === "my-work") {
        if (!canNavigate()) throw new Error("Save/discard the current edit before opening the inbox.");
        setInboxItemId(null); setInboxFilters(parse(MyWorkFiltersSchema, JSON.parse(result.argument))); setRoundupFilters(undefined); openGlobal("Dashboard"); return;
      }
      if (result.name === "dependency-roundup") {
        if (!canNavigate()) throw new Error("Save/discard the current edit before opening the roundup.");
        setInboxItemId(null); setInboxFilters(undefined); setRoundupFilters(parse(RoundupFiltersSchema, JSON.parse(result.argument))); openGlobal("Dashboard"); return;
      }
      if (result.name === "about") { openSettings("about"); return; }
      if (result.name === "sidebar") {
        if (result.argument && !["open", "close"].includes(result.argument)) throw new Error("Use /sidebar [open|close].");
        if (result.argument === "close" || !result.argument && panelVisible) hidePanel();
        else await showPanel(isGlobalPanel(shownPanel) || resourceSettings(shownPanel) ? "Insights" : shownPanel);
        return;
      }
      throw new Error(`This desktop binding has no handler for ${result.name}. The queued action was not acknowledged or sent to a model.`);
    }
    if (result.kind === "continue-work") {
      const target = client.getState().snapshot?.sessions.find((session) => session.id === result.review.sessionId);
      if (!target || result.review.profileId !== client.profileId) throw new Error("The actual continuation owner changed. No draft was consumed.");
      setContinueChoice({ review: result.review, editor: editorFor(target) }); return;
    }
    if (result.kind === "profiles") { openSettings("general"); return; }
    if (result.kind === "profile") { await openProfile(result.profileId); return; }
    if (result.kind === "ok") { setNotice(result.message, true); return; }
    if (result.kind === "text") return;
    if (result.kind === "copy") { await window.moguri.copyText(result.text); setNotice("Copied.", true); return; }
    if (result.kind === "export") { const saved = await window.moguri.saveDocument(result.document); setNotice(saved ? `Export saved to ${saved.path}.` : "Export cancelled. Stored copies are unchanged.", true); return; }
    if (result.kind === "artifact-editor") {
      if (!canNavigate()) throw new Error("Save your current edit before opening another retained document.");
      setArtifactRequest(result.artifact); await showPanel("Artifacts"); return;
    }
    if (result.kind === "session") {
      if (result.side) { setSideSessionId(result.sessionId); await showPanel("Side chat"); }
      else await chooseSession(result.sessionId);
      return;
    }
    if (result.panel === "Suggestions") setPastPrompts({ sessionId: session?.id ?? null, allProjects: result.allProjects ?? true });
    else if (result.panel === "Settings") openSettings("general");
    else if (result.panel === "Models") { document.querySelector<HTMLButtonElement>('[data-composer-control="model"]')?.click(); }
    else if (result.panel === "Queue") {
      const queue = document.querySelector(".queue");
      if (queue) queue.scrollIntoView({ block: "nearest" });
      else setNotice("No undispatched prompts or commands remain in this session's queue.", true);
    }
    else await openSessionPanel(result.panel);
  };
  const handleSlash = async (target: Session, draft: DraftEditor, text: string, held = false) => {
    if (target.status === "archived" && text.trim() === "/restore") {
      await client.commands.restore(target.id, "desktop", target.revision, held);
      if (draft.getState().text === text) draft.reload();
      return;
    }
    if (!text.startsWith("/") && target.projectId && continueWorkInput(text)) {
      const review = await draft.reviewContinueWork();
      setContinueChoice({ review, editor: draft }); return;
    }
    if (draft.getState().text !== text || draft.getState().conflict) throw new Error("The original command draft changed. Its newer text was preserved; submit it explicitly.");
    await draft.submit((expectedDraftRevision) => client.commands.submit(target.id, { client: "desktop", expectedDraftRevision, delivery: "queue", held }));
  };
  const commandAttachment = useRef<CommandClientAttachment | null>(null);
  const commandUi = useRef<{ canApply(execution: CommandExecution): boolean; apply(context: CommandViewContext): Promise<CommandViewOutcome> } | null>(null);
  commandUi.current = {
    canApply: (execution) => execution.sessionId === selectedId && execution.profileId === client.profileId && !settingsTab && !settingsUnsaved && !panelDirty &&
      !questionDirty.current && !switchingProfile.current && !profilePending && !nativeModal && !terminalDismiss && !startOpen && !palette,
    apply: async (context) => {
      context.signal.throwIfAborted();
      if (context.sdk !== client || context.sessionId !== selectedId || !canNavigate()) throw new Error("The original queued UI owner or its saved edit changed. No replacement conversation was used.");
      const result = context.result;
      if (result.kind === "client-view" && result.name === "archive") {
        return new Promise<CommandViewOutcome>((resolve, reject) => {
          const nonce = ++sessionActionRequestNonce.current;
          const clear = () => setSessionActionRequest((value) => value?.nonce === nonce ? null : value);
          const abort = () => { clear(); reject(context.signal.reason ?? new Error("The original archive UI owner ended.")); };
          context.signal.addEventListener("abort", abort, { once: true });
          setSessionActionRequest({ sessionId: context.sessionId, action: "archive", nonce, owner: { signal: context.signal, settle: (outcome) => {
            context.signal.removeEventListener("abort", abort); clear(); resolve({ outcome, ...(outcome === "completed" ? {} :
              { diagnostic: outcome === "cancelled" ? "The actual user cancelled this exact archive review." : "The original archive view could not be applied. No replacement session was archived." }) });
          } } });
          if (context.signal.aborted) abort();
        });
      }
      if (result.kind === "continue-work") {
        const target = client.getState().snapshot?.sessions.find((session) => session.id === context.sessionId);
        if (!target || !("command" in result.review)) throw new Error("The original queued continuation review is unavailable. No saved composer was substituted.");
        return new Promise<CommandViewOutcome>((resolve, reject) => {
          const clear = () => setContinueChoice((value) => value?.queued?.context.execution.id === context.execution.id ? null : value);
          const abort = () => { clear(); reject(context.signal.reason ?? new Error("The exact queued continuation owner ended.")); };
          context.signal.addEventListener("abort", abort, { once: true });
          const settle = (outcome: CommandViewOutcome) => { context.signal.removeEventListener("abort", abort); clear(); resolve(outcome); };
          setContinueChoice({ review: result.review, editor: editorFor(target), queued: { context, settle } });
          if (context.signal.aborted) abort();
        });
      }
      if (result.kind === "copy") { await window.moguri.copyText(result.text); setNotice("Copied.", true); return { outcome: "completed" }; }
      if (result.kind === "export") {
        const saved = await window.moguri.saveDocument(result.document);
        setNotice(saved ? `Export saved to ${saved.path}.` : "Export cancelled. Original stored copies are unchanged.", true);
        return { outcome: saved ? "completed" : "cancelled" };
      }
      const sidebarOpen = result.kind === "client-view" && result.name === "sidebar" ?
        result.argument === "open" || result.argument !== "close" && !panelVisible : null;
      await applySlash(result);
      await waitForCommandSurface(context.signal, () => {
        const shell = document.querySelector<HTMLElement>(".app-shell");
        if (!shell || shell.inert) return false;
        if (result.kind === "profile") return shell.dataset.profileId === result.profileId;
        if (shell.dataset.profileId !== context.execution.profileId) return false;
        if (result.kind === "session") return result.side ? shell.dataset.sideSessionId === result.sessionId &&
          document.querySelector<HTMLElement>(".side-read-only")?.dataset.sideSessionId === result.sessionId : shell.dataset.sessionId === result.sessionId;
        if (result.kind === "profiles") return Boolean(document.querySelector('[data-settings-tab="general"]'));
        if (result.kind === "artifact-editor") {
          const editor = document.querySelector<HTMLElement>(".artifact-panel");
          return editor?.dataset.editingArtifactId === (result.artifact.id ?? "new") && editor.dataset.editingRevision === String(result.artifact.revision);
        }
        if (result.kind === "client-view") {
          if (result.name === "session") return shell.dataset.sessionId === context.sessionId && !document.querySelector(".settings-layout, .global-page");
          if (result.name === "sessions") return shell.classList.contains("nav-open") && Boolean(document.querySelector('.nav-tabs button[aria-pressed="true"]')?.textContent?.includes("Sessions"));
          if (result.name === "sidebar") return shell.classList.contains("context-open") === sidebarOpen;
          if (result.name === "about") return Boolean(document.querySelector('[data-settings-tab="about"]'));
          if (result.name === "my-work") {
            const inbox = document.querySelector<HTMLElement>(".my-work-inbox[data-ready='true']");
            return Boolean(inbox && inbox.dataset.filters === result.argument);
          }
          if (result.name === "dependency-roundup") {
            const roundup = document.querySelector<HTMLElement>(".dependency-roundup[data-ready='true']");
            return Boolean(roundup && roundup.dataset.filters === result.argument);
          }
          const target = result.name === "work-items" ? "Work item" : result.name === "code-requests" ? "Code change" : null;
          return target !== null && shell.classList.contains("context-open") && document.querySelector<HTMLElement>("#session-sidebar")?.dataset.sessionPanel === target;
        }
        if (result.kind !== "panel") return true;
        if (result.panel === "Models") return Boolean(document.querySelector('.model-popover[role="dialog"]:popover-open'));
        if (result.panel === "Queue") return Boolean(document.querySelector(".queue, .notice.info"));
        if (result.panel === "Settings") return Boolean(document.querySelector('[data-settings-tab="general"]'));
        const settings = resourceSettings(result.panel);
        if (settings) return Boolean(document.querySelector(`[data-settings-tab="${settings}"]`));
        if (isGlobalPanel(result.panel)) return Boolean(document.querySelector(`.global-page[aria-label="${result.panel} workspace"]`));
        const side = document.querySelector<HTMLElement>("#session-sidebar"), expected = result.panel === "PR" || result.panel === "Changes" ? "Code change" : result.panel;
        return shell.classList.contains("context-open") && side?.dataset.sessionPanel === expected && side.dataset.sourceSessionId === context.sessionId;
      });
      return { outcome: "completed" };
    },
  };
  useEffect(() => {
    if (status !== "connected") return;
    let closed = false, attached: CommandClientAttachment | undefined;
    const apply = (context: CommandViewContext) => {
      const owner = commandUi.current;
      if (!owner) throw new Error("The actual queued UI owner is closed.");
      return owner.apply(context);
    };
    void client.commands.attach("desktop", {
      panel: apply, session: apply, profiles: apply, profile: apply, copy: apply, export: apply, "artifact-editor": apply, "continue-work": apply,
      "client-view:session": apply, "client-view:sessions": apply, "client-view:work-items": apply, "client-view:code-requests": apply, "client-view:sidebar": apply, "client-view:archive": apply,
      "client-view:my-work": apply, "client-view:about": apply,
    }, { canApply: (execution) => !closed && (commandUi.current?.canApply(execution) ?? false), onError: (error) => setNotice(error.message) })
      .then((value) => { attached = value; if (closed) return value.dispose(); commandAttachment.current = value; })
      .catch((error: unknown) => setNotice(error instanceof Error ? error.message : "The original queued UI client could not attach."));
    return () => {
      closed = true; if (commandAttachment.current === attached) commandAttachment.current = null;
      if (attached) void attached.dispose().catch((error: unknown) => console.error("Queued UI detach remains unconfirmed:", error instanceof Error ? error.message : "original client cleanup failed"));
    };
  }, [client, status]);
  useEffect(() => { commandAttachment.current?.wake(); }, [selectedId, settingsTab, settingsUnsaved, panelDirty, profilePending, nativeModal, terminalDismiss, startOpen, palette]);
  const closeStart = () => { setStartOpen(false); document.querySelector<HTMLButtonElement>(".start-trigger")?.focus(); };
  const showStart = (mode: "choose" | "import" | "clone", addOnly = false) => { if (canNavigate()) { setStartView({ mode, addOnly }); setStartOpen(true); } };
  const openStart = () => showStart("choose");
  const closeAddProject = (restore = true) => { const anchor = addProjectAt?.trigger; setAddProjectAt(null); if (restore && anchor) queueMicrotask(() => { if (anchor.isConnected) anchor.focus(); }); };
  const startSession = async (projectId: string | null, overrides?: ControlDefaults) => {
    if (!canNavigate()) throw new Error("Save existing edits before starting a new chat.");
    if (!await confirmTerminalNavigation()) return;
    if (!leaveSurface()) throw new Error("Save existing edits before starting a new chat.");
    await editor?.flush();
    const result = await client.sessions.create(projectId, undefined, overrides);
    if (!result.id) throw new Error("The new chat was not acknowledged. Existing drafts are preserved.");
    // A new chat starts with the right sidebar closed instead of reopening the last panel (for example Side chat).
    // An open Terminal stays: it is the user's live console, and the new chat gets its own.
    selectMainSession(result.id, projectId); setArchived(false); setNavOpen(false); setBoardOpen(false); setSideSessionId(null); if (panel !== "Terminal") setPanelOpen(false); closeStart();
  };
  useEffect(() => {
    const keyboard = (event: KeyboardEvent) => {
      if (single || event.defaultPrevented || event.isComposing || switchingProfile.current || nativeModal || terminalDismiss || composerMenuOpen || event.target instanceof Element && event.target.closest(".ghostty-host, .shortcut-field")) return;
      if (shortcutMatches(event, snapshot?.settings.values.shortcuts?.commands ?? "Primary+KeyK")) { event.preventDefault(); if (!event.repeat) setPalette((open) => !open); }
      if (event.key === "Escape") { setPalette(false); setNavOpen(false); }
    };
    window.addEventListener("keydown", keyboard);
    return () => window.removeEventListener("keydown", keyboard);
  }, [single, nativeModal, terminalDismiss, composerMenuOpen, snapshot?.settings.values.shortcuts?.commands]);
  const openAskMoguri = async () => { if (!canNavigate()) return; const result = await client.sessions.askMoguri(); await chooseSession(result.id!); };
  const prepareTour = (step: TourStep) => {
    setNavOpen(!step.view);
    if (step.view === "providers") openSettings("providers");
    else if (step.view === "chat" && !session) void run(openAskMoguri);
    else if (step.view === "chat" && (settingsTab || boardOpen || globalView || externalId)) beforeHidingTerminal(() => { leaveSurface(); });
  };
  const [handoffFor, setHandoffFor] = useState<string | null>(null);
  const draftForTour = (sessionId: string, text: string) => {
    const target = snapshot?.sessions.find((entry) => entry.id === sessionId);
    if (!target || draftedByTour.current.has(sessionId)) return;
    draftedByTour.current.add(sessionId);
    const draft = editorFor(target), { text: written, attachments } = draft.getState();
    if (!written && !attachments.length) draft.edit(text);
  };
  const openHint = (action: HintAction) => {
    switch (action) {
      case "tour": if (guide.level) startTour(client.profileId, guide.level); else openSettingsLink("#settings/general/experience-with-coding-agents"); break;
      case "ask": void run(openAskMoguri); break;
      case "commands": setPalette(true); break;
      case "inbox": openGlobal("Attention"); break;
      case "automations": openGlobal("Automations"); break;
      case "capabilities": openSkills("Skills"); break;
      case "budgets": openSettings("budgets"); break;
      case "guardrails": openSettings("permissions"); break;
      case "side-chat": void showPanel("Side chat"); break;
      case "code-change": void showPanel("Code change"); break;
    }
  };
  const chatContent = session && snapshot ? <>
    <HomeWriterReview key={`${client.profileId}:${session.id}`} sdk={client} session={session} snapshot={snapshot} chooseSession={chooseSession} />
    {activeWorkspace?.status === "creating" && <p className="fine-print" role="status">Preparing the isolated worktree. Queued prompts wait for its actual root; the original checkout is not used.</p>}
    {groupPreparation && <p className="fine-print" role="status">Preparing worktrees for this prompt: {groupPreparation}.</p>}
    <HandoffNotice sdk={client} snapshot={snapshot} session={session} openSession={chooseSession} run={run} />
    <LimitApproachBanner sdk={client} snapshot={snapshot} session={session} run={run} />
    <InterruptedNotice sdk={client} snapshot={snapshot} session={session} run={run} />
    {session.toolRecovery?.turnId === session.turnId && <Alert as="p" tone="warning" role="status">The agent is continuing read-only recovery. An original tool still has unconfirmed effects or cleanup; further writes remain fenced.</Alert>}
    {continuedWork && <section className="continuation-status" role="status" aria-label="Project work status">
      <div><strong>{continuedWork.source.title}</strong><p>{continuedWork.status} / one delegated {autonomyLabel(continuedWork.controls.autonomy)} task to its PR; this chat's controls are unchanged.</p>
        {continuedWork.diagnostic && <p>{continuedWork.diagnostic}</p>}</div>
      {continuedWork.sessionId && snapshot.sessions.some((session) => session.id === continuedWork.sessionId) && <button type="button" onClick={() => void chooseSession(continuedWork.sessionId!)}>Open task</button>}
      {activeProjectWork(continuedWork) && <button type="button" onClick={() => void run(() => client.kanban.cancel(continuedWork.id))}>Stop task</button>}
      {continuedWork.prUrl && <button type="button" onClick={() => void run(async () => { await window.moguri.openExternal(continuedWork.prUrl!); })}>Open published PR</button>}
    </section>}
    <Timeline key={JSON.stringify([client.profileId, session.id])} session={session} editor={editorFor(session)} snapshot={snapshot} run={run} client={client} modal={setNativeModal} reviewPrompts={() => setPastPrompts({ sessionId: session.id, allProjects: true })}
      openInBrowser={async (url) => { await client.sessions.browser(session.id, url); await showPanel("Browser"); }}
      runCommand={session.status === "archived" || !sessionPanels.includes("Terminal") || !["Local", "Remote"].includes(session.controls.env) ? undefined : { pending: Boolean(terminalCommand), run: (text) => {
        // Arm the command only once its chat's Terminal is actually shown; a refused navigation leaves nothing behind to run later.
        if (terminalCommand) return;
        if (!(panelVisible && shownPanel === "Terminal")) {
          if (!leaveSurface()) return;
          setPanel("Terminal"); setPanelOpen(true);
        }
        // No ordinary auto-start intent: the command owns opening its console, so a failed start discards it instead of retrying.
        setTerminalCommand({ id: crypto.randomUUID(), sessionId: session.id, env: session.controls.env, text });
      } }} />
    {pendingQuestion && <QuestionCard key={pendingQuestion.batch?.id ?? pendingQuestion.id} sdk={client} question={pendingQuestion} questions={snapshot.questions} onDirty={questionDirtyChanged}
      decisionPending={questionBatch(snapshot.questions, pendingQuestion).some((question) => decisionReview?.source.kind === "question" && question.id === decisionReview.source.questionId)} />}
    {session.kind === "metachat" && <ConfigurationProposals sdk={client} snapshot={snapshot} session={session} modal={setNativeModal} />}
    <RepositoryProposal key={`${client.profileId}:${session.id}`} sdk={client} session={session} snapshot={snapshot} />
    <RepositoryCreation key={`repository-creation:${client.profileId}:${session.id}`} sdk={client} session={session} snapshot={snapshot} />
    <InstallerPreference key={`installer:${client.profileId}:${session.id}`} sdk={client} session={session} snapshot={snapshot} />
    <ApprovalCard sdk={client} session={session} snapshot={snapshot} busy={busy} run={run} reviewing={decisionReview?.source.kind === "tool" && decisionReview.source.approvalId === session.pendingApproval?.id} />
    {editor ? <Queue key={JSON.stringify(["queue", client.profileId, session.id])} session={session} snapshot={snapshot} command={command} client={client} modal={setNativeModal} editor={editor} /> :
      session.queue.length > 0 && <Queue key={JSON.stringify(["queue", client.profileId, session.id])} session={session} snapshot={snapshot} command={command} client={client} modal={setNativeModal} />}
    {editor && <ChatComposer key={session.id} session={session} project={project && activeWorkspace ? { ...project, path: activeWorkspace.path } : project} snapshot={snapshot} client={client} editor={editor} run={run} busy={busy} connected={status === "connected"} onConnect={() => openSettings("providers")} onSlash={handleSlash} onTerminal={() => void showPanel("Terminal")} onWorkItem={() => void showPanel("Work item")} onStartupDefaults={() => openSettings("startup")} onMenuChange={setComposerMenuOpen} onGuardrails={() => openSettings("permissions")} onLocalModels={() => openSettings("localModels")} onRemote={() => openSettings("remote")} onSandbox={() => openSettings("sendbox")} onRouting={() => openSettings("kupo")} onDecisions={() => openSettings("decisions")} onVoiceSettings={() => openSettings("voice")} />}
  </> : null;
  const presentationModels = status === "connected" && snapshot && isModelDiscoveryPending(snapshot.provider) &&
    cachedModels.profileId === client.profileId && cachedModels.storeId === client.connection.storeId ? cachedModels.models : [];
  const pendingProposals = snapshot?.proposals.filter((proposal) => proposal.status === "pending" && proposal.actor === "model").length ?? 0;
  const inboxUnread = Boolean(snapshot?.settings.values.notifications.inApp && (unreadAttention(snapshot) || waitingExternal(snapshot).length > 0));
  return <StartupModelContext.Provider value={presentationModels}><PolicyNavigationContext.Provider value={openPolicy}><SettingsLinkContext.Provider value={openSettingsLink}><ProjectFolderActions.Provider value={requestProjectAction}><div inert={profilePending} aria-busy={profilePending} style={shellStyle}
    data-profile-id={client.profileId} data-session-id={selectedId ?? ""} data-side-session-id={sideSessionId ?? ""} data-service-status={status}
    className={`app-shell ${single ? "one-chat-shell" : ""} ${navOpen ? "nav-open" : ""} ${panelVisible ? "context-open" : ""} ${panelExpanded ? "context-maximized" : ""}`}>
    <header className="titlebar">
      <AboutPopover sdk={client} disabled={panelDirty || settingsUnsaved || profilePending} prepareMaintenance={prepareRestart} openDetails={() => openSettings("about")} />
      <span className="titlebar-project">{singleShown ? "One chat" : globalView ? globalLabel(globalView) : externalId ? "External sessions" : project?.name ?? "Chats"}</span>
    </header>
    <nav id="project-navigation" className="project-nav" aria-label="Projects and sessions">
      <SidebarResizer side="left" value={navWidth} min={180} max={leftMax} onChange={setLeftWidth} controls="project-navigation" />
      <div className="nav-heading"><span>Workspace</span></div>
      <button className="new-session start-trigger" aria-label="New" onClick={openStart} disabled={!snapshot}><Icon name="Plus" />New</button>
      {/* Resources and list tabs stay pinned; only the session list below them scrolls. */}
      <nav className="global-navigation" aria-label="Profile resources">{globalNavigation.map(({ view, icon }) => <button key={view} className="settings-nav-button" aria-label={globalLabel(view)} aria-description={view === "Attention" && inboxUnread ? "Unread notifications" : view === "Skills" && pendingProposals ? `${pendingProposals} suggested improvement${pendingProposals === 1 ? "" : "s"} to review` : undefined} aria-pressed={globalView === view} onClick={() => openGlobal(view, true)}><Icon name={icon} />{globalLabel(view)}{(view === "Attention" && inboxUnread || view === "Skills" && pendingProposals > 0) && <span className="attention-unread-dot" aria-hidden="true" />}</button>)}</nav>
      <div className="nav-tabs"><button aria-pressed={!archived && !boardOpen} onClick={() => openSessionList(false)}>Sessions</button><button aria-pressed={archived && !boardOpen} onClick={() => openSessionList(true)}>Archived</button><button aria-pressed={boardOpen} disabled={!project} onClick={openBoard}>Issues</button></div>
      <div className="nav-scroll" onContextMenu={(event) => {
        // Rows with their own menu prevent the default; text fields keep the system menu. Portaled menus bubble here too.
        if (!snapshot || event.defaultPrevented || !(event.target instanceof Element) || !event.currentTarget.contains(event.target) || event.target.closest("input, textarea, .session-link, .session-row")) return;
        event.preventDefault(); setAddProjectAt({ x: event.clientX, y: event.clientY, anchor: event.currentTarget, trigger: null });
      }}>
      {away && <p className="host-current" role="status"><Icon name="Computer" /><span>Working on {away.name}</span><button type="button" className="quiet" onClick={() => void run(async () => { await openHost(null); })}>Back to this computer</button></p>}
      {snapshot && <WorkspaceNavigation key={client.profileId} sdk={client} snapshot={snapshot} selectedId={externalId ? null : selectedId} archived={archived && !boardOpen} issues={boardOpen} busy={busy} chooseSession={chooseSession} chooseProject={chooseProject} startSession={startSession} tourProjectId={tourTask === "project-chat" ? tourProject(snapshot, tour?.projectId)?.id : undefined} openKanban={openKanban} settings={projectSettings} setUpAgents={() => openSettings("providers")} addProjectOpen={Boolean(addProjectAt?.trigger)} toggleAddProject={(anchor) => {
          if (addProjectAt) { closeAddProject(); return; }
          const bounds = anchor.getBoundingClientRect(); setAddProjectAt({ x: bounds.left, y: bounds.bottom, anchor, trigger: anchor });
        }} terminal={projectTerminal} modal={setNativeModal} allow={canNavigate} prepareSession={async (id) => { await editors.current.get(id)?.flush(); }}
        setupSandbox={() => openSettings("sendbox")}
        sessionActionRequest={sessionActionRequest} onSessionActionRequestHandled={(nonce) => setSessionActionRequest((request) => request?.nonce === nonce ? null : request)}
        projectActionRequest={projectActionRequest} onProjectActionRequestHandled={(nonce) => setProjectActionRequest((request) => request?.nonce === nonce ? null : request)} />}
      {snapshot && !archived && !boardOpen && <HostSessionsGroup views={hosts.views} current={away?.id ?? null} open={(target, sessionId) => void run(async () => { await openHost(target, sessionId); })} />}
      {snapshot && !archived && !boardOpen && <ExternalSessionsGroup sdk={client} snapshot={snapshot} selectedId={externalId} open={openExternal} />}
      </div>
      <div className="nav-footer">
        <div className="profile-actions">
        {snapshot && <ProfileMenu key={client.profileId} sdk={client} snapshot={snapshot} onSwitch={async (id) => { await openProfile(id); }} onManage={() => openSettings("general")}
          onError={(text) => setNotice(text)} onCreated={async (id) => {
            // D76: a profile created here opens with its own onboarding, even when the app otherwise uses manual onboarding.
            onboardProfile.current = id;
            try { await openProfile(id); }
            catch (error) { setNotice(`The new profile was created. ${error instanceof Error ? error.message : "Switch to it from the sidebar."}`); }
          }} />}
        {snapshot && <PlanUsageButton sdk={client} snapshot={snapshot} />}
        <Tooltip content="Ask Moguri"><button className="icon-button" aria-label="ask Moguri" onClick={() => void run(openAskMoguri)}><img className="ask-mascot" src={mascot} alt="" /></button></Tooltip>
        <Tooltip content="Settings"><button className="icon-button" aria-label="Settings" aria-pressed={settingsTab !== null} onClick={() => { if (settingsTab) leaveSettings(); else openSettings("general"); }}><Icon name="Settings" /></button></Tooltip>
        </div>
        <SidebarDisk sdk={client} openSettings={() => openSettings("retention")} modal={setNativeModal} />
        {status !== "connected" && <div className="connection-line" role="status"><span className={`status-dot ${status === "connecting" ? "running" : "failed"}`} />{away?.name ?? "Local service"} {status}</div>}
      </div>
    </nav>
    <main className="main-pane" inert={panelExpanded} style={panelExpanded ? { display: "none" } : undefined}>
      <UpdateReadyPrompt sdk={client} prepareMaintenance={prepareRestart} />
      <WhatsNewPrompt open={() => openGlobal("What's new")} />
      {snapshot && !onboardingOpen && settingsTab !== "providers" && <ClaudeSignInBanner key={client.profileId} sdk={client} snapshot={snapshot} session={externalId ? undefined : session} elsewhere={away?.name ?? null} />}
      {snapshot && !single && !onboardingOpen && !settingsTab && (window.moguri.automaticOnboarding || guide.level) && <Suspense fallback={null}><GuideHints key={client.profileId} profileId={client.profileId} guide={guide} snapshot={snapshot} session={externalId ? undefined : session}
        keys={{ commands: shortcutText(snapshot.settings.values.shortcuts?.commands ?? "Primary+KeyK"), hold: hostIs === "mac" ? "Cmd+Enter" : "Ctrl+Enter" }} open={openHint} /></Suspense>}
      {(notice || connectionError) && <Alert className={`notice ${notice?.info && !connectionError ? "info" : "error"}`} role={notice?.info && !connectionError ? "status" : "alert"} onDismiss={() => setNotice(null)}>{connectionError ?? notice?.text}</Alert>}
      {singleShown && snapshot ? <OneChat key={client.profileId} sdk={client} snapshot={snapshot} focusSessionId={selectedId} busy={busy} run={run} editorFor={editorFor} openSettings={() => openSettings("general")} /> :
      boardOpen && snapshot && project ? <Suspense fallback={<div className="loading-state" role="status">Loading project Kanban...</div>}><ProjectBoard key={project.id} sdk={client} project={project} snapshot={snapshot} onBack={leaveSurface} onUnsavedChange={reportSettingsUnsaved} onSettings={() => projectSettings(project.id)} openSession={chooseSession} chooseReviewModel={() => openSettings("providers")}>{chatContent}</ProjectBoard></Suspense> :
      settingsTab && snapshot ? <Suspense fallback={<div className="loading-state" role="status">Loading shared SDK settings...</div>}><SettingsPanel sdk={client} snapshot={snapshot} restartOnboarding={() => { if (leaveSettings()) setOnboardingOpen(true); }} openWhatsNew={() => openGlobal("What's new")} startTour={(level) => { if (leaveSettings()) startTour(client.profileId, level); }} session={(session?.projectId ?? null) === (project?.id ?? null) ? session : undefined} project={project} configurationProjectId={settingsProjectId} selectConfigurationProject={setSettingsProjectId} initialTab={settingsTab} policyFocus={policyFocus} settingFocus={settingFocus} mcpProposal={mcpProposal} onMcpProposalHandled={() => setMcpProposal(null)} artifactRequest={artifactRequest} onArtifactRequestHandled={() => setArtifactRequest(null)} onBack={leaveSettings} onUnsavedChange={reportSettingsUnsaved} onSwitchProfile={async (id) => { await openProfile(id); }} openSession={(id) => { void chooseSession(id); }} prepareMaintenance={prepareMaintenance} openTerminal={() => { setTerminalIntent({ panel: "Terminal", sessionId: session?.id ?? null }); setSettingsTab(null); reportSettingsUnsaved(false); setPanel("Terminal"); setPanelOpen(true); }} /></Suspense> :
      externalId && externalFeed && snapshot ? <ExternalChatView key={`${client.profileId}:${externalId}`} sdk={client} snapshot={snapshot} feed={externalFeed} toggleNavigation={() => setNavOpen((value) => !value)}
        chooseSession={chooseSession} openSettings={() => openSettings("providers")} modal={setNativeModal} /> :
      globalView && snapshot ? <section className="global-page" aria-label={`${globalLabel(globalView)} workspace`}>
        <header className="global-toolbar"><button className="icon-button" aria-label="Back to chat" onClick={() => { if (canNavigate()) beforeHidingTerminal(() => { leaveSurface(); }); }}><Icon name="Back" /></button><h1>{globalLabel(globalView)}</h1>
        </header>
        <div className={`global-content panel-${globalView.toLowerCase().replaceAll("'", "").replaceAll(" ", "-")}`}>{globalView === "Automations" ? <><WaitsPanel sdk={client} snapshot={snapshot} run={run} openSession={(id) => void chooseSession(id)} />
          <AutomationsPanel sdk={client} snapshot={snapshot} run={run} openSession={(id) => void chooseSession(id)} />
          <ScheduledPromptsPanel sdk={client} snapshot={snapshot} run={run} openSession={(id) => void chooseSession(id)} openTools={() => openSkills("Tools")} /></> :
          globalView === "Skills" ? <SkillsWorkspace key={client.profileId} sdk={client} snapshot={snapshot} tab={skillsTab} setTab={setSkillsTab} openSettings={openSettings} openSession={chooseSession} openAutomations={() => openGlobal("Automations")} run={run} /> :
          globalView === "What's new" ? <WhatsNewPage /> :
          globalView === "Ideas" ? <IdeasWorkspace key={client.profileId} sdk={client} snapshot={snapshot} openSession={chooseSession}
            keepAsDraft={(id, text) => { const target = client.getState().snapshot?.sessions.find((value) => value.id === id); if (target) editorFor(target).edit(text); }} /> :
          <>{globalView === "Attention" && <ExternalApprovalsInbox sdk={client} snapshot={snapshot} open={openExternal} />}<ContextPanel key={`${client.profileId}-${globalView}`} panel={globalView} events={events} client={client} run={run} snapshot={snapshot} prUrl={null} sideId={null} selectSide={setSideSessionId} onDirty={reportPanelDirty} onSlash={handleSlash} editorFor={editorFor} chooseSession={chooseSession} openSettings={openSettings} openSkills={openSkills} openAutomations={() => openGlobal("Automations")} setupSandbox={() => openSettings("sendbox")} modal={setNativeModal} nativeAllowed={!palette && !nativeModal} initialWorkItemId={inboxItemId} initialWorkFilters={inboxFilters} initialRoundupFilters={roundupFilters} chooseWork={openInbox} busy={busy} openPullRequest={(id) => void chooseSession(id, undefined, "Code change")} /></>}
        </div>
      </section> : onboardingOpen && snapshot ? <Suspense fallback={<div className="loading-state" role="status">Loading Getting started...</div>}>
        <Onboarding key={client.profileId} sdk={client} snapshot={snapshot} onClose={() => setOnboardingOpen(false)} startTour={(level) => { setOnboardingOpen(false); startTour(client.profileId, level); }}
          openProviders={() => { setOnboardingOpen(false); openSettings("providers"); }} /></Suspense> : <>
      <header className="session-header" data-session-id={session?.id}>
        <button className="icon-button nav-toggle" aria-label="Toggle projects" onClick={() => setNavOpen((value) => !value)}><Icon name="Files" /></button>
        {session?.parentSessionId && <button className="icon-button" aria-label="Open parent session" title="Parent session" onClick={() => void chooseSession(session.parentSessionId!)}><Icon name="Back" /></button>}
        <div className="session-heading"><h1 tabIndex={-1}>{session ? title(session, 64, "New chat") : "Your workspace"}</h1>{!session && <span>Start a chat, with or without a project.</span>}</div>
        {session && <div className="session-header-actions">
          {session.projectId && session.status !== "archived" && (() => {
            const configuration = snapshot?.projectConfigurations.find((entry) => entry.projectId === session.projectId)?.values;
            const script = configuration?.scripts.find((entry) => entry.id === configuration.repo.runScript);
            const projectName = snapshot?.projects.find((entry) => entry.id === session.projectId)?.name ?? "this project";
            // Archive and delete live in the sidebar menu; hovering or focusing Run reveals a shortcut to the project's settings.
            return <div className="run-control">
              <button className="icon-button" aria-label={script ? `Run ${script.name}` : "Choose how to run this project"} title={script ? `Run: ${script.command}` : "Run: choose a command in project settings"}
                onClick={() => {
                  if (!script) { projectSettings(session.projectId!); return; }
                  void run(async () => { await client.terminal.open(session.id, 80, 24, script.id); setPanel("Terminal"); setPanelOpen(true); });
                }}><Icon name="Play" /></button>
              <button className="icon-button run-control-settings" aria-label={`Project settings for ${projectName}`} title="Project settings"
                onClick={() => projectSettings(session.projectId!)}><Icon name="Settings" /></button>
            </div>;
          })()}
          {session.status !== "archived" && session.kind === "agent" && session.messages.length > 0 && <button className="icon-button" aria-label="Hand off or ask for a second opinion" title="Hand off or ask for a second opinion" onClick={() => setHandoffFor(session.id)}><Icon name="Handoff" /></button>}
          {session.status === "archived" && <button className="icon-button" aria-label="Unarchive this chat" title="Unarchive" onClick={() => void run(() => client.command({ type: "session.restore", sessionId: session.id }))}><Icon name="Up" /></button>}
        </div>}
      </header>
      {!snapshot ? <div className="loading-state" role="status"><div className="skeleton" /><div className="skeleton short" /><p>Connecting to your local workspace...</p></div> :
        !session ? <div className="welcome">
          <img className="welcome-mascot" src={mascot} alt="Moguri face and bat-wing mascot" /><h2>What are we working on{snapshot.settings.values.user?.name ? `, ${snapshot.settings.values.user.name}` : ""}?</h2><p>Start a project-free conversation or open a workspace. Nothing runs until you ask.</p>
          <p className="welcome-start-hint">Choose New to open a chat or a project.</p>
          <button onClick={() => openSettings("providers")}>Configure model providers</button>
        </div> :
        chatContent}
      </>}
    </main>
    <aside id="session-sidebar" className="context-pane" aria-label="Session sidebar" data-session-panel={shownPanel} data-source-session-id={externalId ?? session?.id ?? ""}>
      {!panelExpanded && <SidebarResizer side="right" value={contextWidth} min={240} max={rightMax} onChange={setRightWidth} controls="session-sidebar" />}
      <header className="context-heading"><strong>{shownPanel}</strong>
        <button className="icon-button" aria-label={panelMaximized ? "Restore session sidebar" : "Maximize session sidebar"} title={panelMaximized ? "Restore split view" : "Expand over chat; keep navigation visible"} onClick={() => { if (canChangePanel()) setPanelMaximized((value) => !value); }}><Icon name={panelMaximized ? "Minimize" : "Maximize"} /></button>
        <button className="icon-button" aria-label="Hide session sidebar" title="Hide session sidebar" onClick={hidePanel}><Icon name="PanelRight" /></button></header>
      <div className={`context-content panel-${shownPanel.toLowerCase().replaceAll(" ", "-")}`}>
        {panelVisible && externalFeed && snapshot ? <ExternalPanel key={`${client.profileId}-${externalId}-${shownPanel}`} panel={shownPanel} sdk={client} snapshot={snapshot} feed={externalFeed} /> :
          panelVisible && <ContextPanel key={`${client.profileId}-${session?.id}-${shownPanel}`} panel={shownPanel} session={session} project={project} events={events} client={client} run={run} openKanban={(id) => void openKanban(id)} snapshot={snapshot} prUrl={connectedPr} sideId={sideSessionId} selectSide={setSideSessionId} onDirty={reportPanelDirty} onSlash={handleSlash} editorFor={editorFor} chooseSession={chooseSession} openSettings={openSettings} openSkills={openSkills} setupSandbox={() => openSettings("sendbox")} modal={setNativeModal} visible={panelVisible} terminalAutoStart={terminalIntent?.panel === shownPanel && terminalIntent.sessionId === session?.id && terminalIntent.ownership !== "agent"} terminalShowAgent={terminalIntent?.panel === shownPanel && terminalIntent.sessionId === session?.id && terminalIntent.ownership === "agent"} onTerminalOpeningHandled={() => terminalOpeningHandled(terminalIntent)}
          terminalCommand={terminalCommand?.sessionId === session?.id ? terminalCommand : null} onTerminalCommandHandled={(id) => setTerminalCommand((pending) => pending?.id === id ? null : pending)} nativeAllowed={!palette && !nativeModal && !handoffFor && !terminalDismiss && !composerMenuOpen && !tour && panelVisible} />}
      </div>
      <footer className="context-footer">{externalId ? "Read-only view of the external session" : "Bound to the main session"}</footer>
    </aside>
    <nav className="panel-rail" aria-label="Sidebar panels" onScroll={() => setPanelTooltip(null)}>{sessionPanels.map((item) => {
      const pressed = panelVisible && shownPanel === item, badge = panelBadges[item];
      return <button key={item} data-sidebar-panel={item} className={pressed ? "active" : ""} aria-label={item} aria-description={badge?.hint} aria-describedby={panelTooltip?.panel === item ? "sidebar-panel-tooltip" : undefined} aria-pressed={pressed} aria-expanded={pressed} aria-controls="session-sidebar"
      onMouseEnter={(event) => showPanelTooltip({ panel: item, top: event.currentTarget.getBoundingClientRect().top })}
      onMouseLeave={leavePanelTooltip} onFocus={(event) => { if (event.currentTarget.matches(":focus-visible")) showPanelTooltip({ panel: item, top: event.currentTarget.getBoundingClientRect().top }); }} onBlur={leavePanelTooltip}
      onClick={() => { if (panelLinks(item).length) setPanelTooltip(null); if (pressed) hidePanel(); else void showPanel(item, item === "Terminal" && badge ? "agent" : undefined); }}><Icon name={item} />{badge && <span className="panel-badge" aria-hidden="true">{badge.value}</span>}</button>;
    })}</nav>
    {panelTooltip && <div id="sidebar-panel-tooltip" className="sidebar-tooltip" role="tooltip" data-cards={panelLinks(panelTooltip.panel).length > 0 || undefined} onMouseEnter={() => clearTimeout(panelTooltipTimer.current)} onMouseLeave={leavePanelTooltip}
      style={panelLinks(panelTooltip.panel).length ? { bottom: Math.max(8, window.innerHeight - panelTooltip.top - 200), maxHeight: "60vh" } : { top: Math.min(panelTooltip.top, window.innerHeight - 42) }}>{panelTooltip.panel}{panelBadges[panelTooltip.panel] && <small>{panelBadges[panelTooltip.panel]!.hint}</small>}
      {panelLinks(panelTooltip.panel).map((url) => <GithubCardView key={url} sdk={client} url={url} delay={250} />)}</div>}
    {terminalDismiss && <TerminalCloseReview sdk={client} cancel={() => { terminalDismiss.cancel?.(); setTerminalDismiss(null); }} confirm={() => { const { action } = terminalDismiss; setTerminalDismiss(null); action(); }} />}
    {handoffFor && snapshot && (() => { const source = snapshot.sessions.find((value) => value.id === handoffFor); return source && <HandoffDialog key={handoffFor} sdk={client} snapshot={snapshot} session={source}
      close={() => setHandoffFor(null)} openSession={chooseSession} notice={(text) => setNotice(text, true)} />; })()}
    {continueChoice && <ContinueWorkDialog key={`${client.profileId}-${continueChoice.review.sessionId}-${"command" in continueChoice.review ? continueChoice.review.command.executionId : continueChoice.review.expectedRevision}`} sdk={client}
      editor={continueChoice.editor} review={continueChoice.review} close={() => {
        if (continueChoice.queued) continueChoice.queued.settle({ outcome: "cancelled", restoreInput: true, diagnostic: "The actual user cancelled this original continuation before choosing a route." });
        else setContinueChoice(null);
      }} modal={setNativeModal} chooseQueued={continueChoice.queued ? async (choice) => {
        const owned = continueChoice.queued;
        if (!owned || owned.context.sdk !== client || owned.context.execution.profileId !== client.profileId) throw new Error("The actual continuation profile changed. No request was substituted.");
        owned.context.signal.throwIfAborted();
        await client.commands.choose(owned.context.clientId, owned.context.claim, choice);
        owned.settle({ outcome: "completed" });
      } : undefined} />}
    {pastPrompts && snapshot && <PastPromptsDialog key={`past-prompts:${client.profileId}`} sdk={client} snapshot={snapshot} session={snapshot.sessions.find((value) => value.id === pastPrompts.sessionId)} allProjects={pastPrompts.allProjects}
      openSession={chooseSession} modal={setNativeModal} close={() => setPastPrompts(null)} />}
    {snapshot && <InterruptedWorkPrompt key={client.profileId} sdk={client} snapshot={snapshot} open={(id) => void chooseSession(id)} modal={setNativeModal} />}
    {addProjectAt && snapshot && <AddProjectMenu point={addProjectAt} localAllowed={snapshot.policy.allowedEnvs.includes("Local")} modal={setNativeModal} choose={(mode) => showStart(mode, true)} close={closeAddProject} />}
    {startOpen && snapshot && <Suspense fallback={<p className="sr-only" role="status">Opening Start...</p>}><StartDialog key={startView.mode} initialMode={startView.mode} sdk={client} snapshot={snapshot} start={startSession} tourTask={tourTask} added={startView.addOnly || tourTask === "project" ? closeStart : undefined} close={closeStart} modal={setNativeModal} openRepositories={() => openSettings("repositories", undefined, closeStart)} /></Suspense>}
    {tour && snapshot && <Suspense fallback={null}><GuideTour key={client.profileId} profileId={client.profileId} level={tour.level} stepId={tour.step} projectId={tour.projectId} snapshot={snapshot} session={externalId || settingsTab || globalView || boardOpen ? undefined : session}
      covered={palette || Boolean(handoffFor) || nativeModal || startOpen || Boolean(terminalDismiss)} prepare={prepareTour} draftPrompt={draftForTour} importProject={() => showStart("import")} askMoguri={() => void run(openAskMoguri)} /></Suspense>}
    {palette && <CommandPalette close={() => setPalette(false)} actions={[
      { name: "Take the guided tour", action: async () => openHint("tour") },
      { name: "Start a chat or project", action: async () => openStart() },
      { name: "Connect a model provider", action: async () => openSettings("providers") },
      { name: "Show Insights and event trace", action: async () => { if (canNavigate()) beforeHidingTerminal(() => { if (leaveSurface()) { setPanel("Insights"); setPanelOpen(true); } }); } },
      { name: "Settings and editable system prompt", action: async () => openSettings("systemPrompt") },
      { name: "Profiles: choose, create or rename", action: async () => openSettings("general") },
      { name: "Capabilities: skills, marketplace, MCP servers and agent tools", action: async () => openSkills("Skills") },
      { name: "Capabilities: custom agents you tag with @handle", action: async () => openSkills("Custom agents") },
      { name: "Ideas for later", action: async () => openGlobal("Ideas") },
      { name: "Artifacts by project", action: async () => openSettings("artifacts") },
      { name: "What's new in Moguri", action: async () => openGlobal("What's new") },
      { name: "Local project issue board", action: async () => openBoard() },
      { name: "Shared dependency cache", action: async () => openSettings("cache") },
      ...(session?.turnId ? [{ name: "Stop active turn", action: () => command({ type: "session.stop", sessionId: session.id }) }] : []),
    ]} />}
  </div>{profilePending && <p className="sr-only" role="status">Opening the selected isolated profile. Existing work stays in its original profile.</p>}</ProjectFolderActions.Provider></SettingsLinkContext.Provider></PolicyNavigationContext.Provider></StartupModelContext.Provider>;
}

function Timeline({ session, editor, snapshot, run, client, modal, label = "Session transcript", navigationLabel = "Conversation turns", rewind = true, openInBrowser, runCommand, reviewPrompts }: {
  session: Session; editor: DraftEditor; snapshot: Snapshot; run: Run; client: MoguriClient; modal: (open: boolean) => void; label?: string; navigationLabel?: string; rewind?: boolean;
  /** Opens a link in this chat's in-app browser panel. Without it, or for links that panel can't show, links open in the default browser. */
  openInBrowser?: (url: string) => Promise<void>;
  /** Runs a shell code block from an assistant message in this chat's user terminal. */
  runCommand?: RunCommand;
  /** Opens the review of earlier prompts from an empty Ask Moguri chat. */
  reviewPrompts?: () => void;
}) {
  const repository = useMemo(() => sessionRepository(session, snapshot), [session, snapshot]);
  // A click opens Moguri's browser; Cmd/Ctrl+click (or a middle click) opens the user's default browser.
  const loadMedia = useCallback<LoadMedia>((path) => client.workspaces.media(session.id, path), [client, session.id]);
  const openLink: OpenLink = (href, external) => void run(async () => {
    if (external || !openInBrowser || !/^https:\/\//i.test(href) || session.status === "archived") { await window.moguri.openExternal(href); return; }
    try { await openInBrowser(href); } catch (error) {
      console.error("Moguri's browser could not open the link; using the default browser:", error instanceof Error ? error.message : "browser unavailable");
      await window.moguri.openExternal(href);
    }
  });
  const pendingInput = useSyncExternalStore(editor.subscribe, () => editor.getState().pendingInput, () => editor.getState().pendingInput);
  const sentPending = useSentInput(pendingInput, session);
  // Once this input's own turn is in the transcript, the turn shows it; the acknowledgement may still be on its way.
  const sentInput = sentPending && session.turnId && session.messages.findLast((message) => message.role === "user")?.text === sentPending.text ? null : sentPending;
  const activity = useSessionActivity(client, session, snapshot);
  const [historyStart, setHistoryStart] = useState<number | null>(null);
  const [commandLimit, setCommandLimit] = useState(10);
  const commands = snapshot.commandExecutions.filter((entry) => entry.sessionId === session.id)
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.id.localeCompare(b.id));
  const recent = useRecentStart(session.messages), start = historyStart ?? recent.start;
  const navigation = useMemo(() => conversationNavigation(snapshot, session.id), [snapshot.profileId, session.id, session.messages, snapshot.questions]);
  const promptAnchors = new Map(navigation.filter((entry) => entry.kind === "prompt").map((entry) => [entry.messageId, entry.id]));
  const answers = new Map<string, Array<Extract<ConversationNavigationEntry, { kind: "answer" }>>>();
  for (const entry of navigation) if (entry.kind === "answer") {
    const values = answers.get(entry.messageId) ?? []; values.push(entry); answers.set(entry.messageId, values);
  }
  const view = useFollowScroll(session.id, JSON.stringify([session.messages.length, session.messages.at(-1)?.text]));
  const entries = activity.activity?.entries ?? [], positions = new Map(activity.activity?.messageOrder.map((entry) => [entry.id, entry.sequence]) ?? []);
  const empty = session.messages.length === 0 && !pendingInput && !sentInput && entries.length === 0 && commands.length === 0;
  const askMoguri = isAskMoguriSession(session);
  const reportDraft = (message: PublicMessage) => askMoguri && message.outcome === "completed" ? moguriReportDraft(message.toolCalls?.[0]?.name ?? "", message.text) : null;
  const groups = new Map<string, PublicMessage[]>();
  for (const message of session.messages.slice(start)) {
    const key = message.turnId || `notice-${message.id}`, group = groups.get(key) ?? [];
    group.push(message); groups.set(key, group);
  }
  const rows = [
    ...[...groups].map(([turnId, messages]) => ({ kind: "turn" as const, id: `turn-${turnId}`, timestamp: messages[0]!.timestamp, turnId, messages })),
    ...commands.slice(-commandLimit).map((execution) => ({ kind: "command" as const, id: `command-${execution.id}`, timestamp: execution.createdAt, execution })),
  ].sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp) || a.id.localeCompare(b.id));
  const renderMessage = (message: PublicMessage) => {
    const outputs = message.attachments ?? [];
    const renderOutputs = (attachments = outputs) => attachments.map((attachment) => attachment.kind === "html" ?
      <InteractiveHtml key={attachment.id} sdk={client} sessionId={session.id} attachment={attachment} /> :
      <AttachmentChip sdk={client} sessionId={session.id} attachment={attachment} key={attachment.id} onOpenChange={modal} />);
    if (message.role === "tool") {
      const draft = reportDraft(message);
      if (draft) return <MoguriReportCard key={`report-${message.id}`} id={message.id} draft={draft} />;
      const visible = outputs.filter((attachment) => !session.messages.some((other) => other.role === "assistant" && other.attachments?.some((item) => item.id === attachment.id)));
      return visible.length ? <article className="message notice" data-tone={outcomeLabel(message.outcome).tone} key={`output-${message.id}`} aria-label="Original tool outputs">
        <header><strong>Tool outputs</strong><StatusBadge className="outcome" status={outcomeLabel(message.outcome)} /></header>{renderOutputs(visible)}</article> : null;
    }
    const hidden = message.role === "assistant" && !message.text.trim() && !outputs.length;
    // The chips below already name each attachment.
    const shownText = message.role === "user" ? sentPromptText(message) : message.text;
    const rich = (text: string, key?: number) => <Suspense key={key} fallback={<p>{text}</p>}><RichMessage text={text} repository={repository} openLink={openLink} settingsLinks loadMedia={message.role === "assistant" ? loadMedia : null} modal={modal} runCommand={message.role === "assistant" && !(session.turnId && message.turnId === session.turnId) ? runCommand : null} /></Suspense>;
    // D94: only a finished answer of an Ask Moguri chat can carry proposal cards; prompts, tool output and other chats never do.
    const proposals = askMoguri && message.role === "assistant" && !(session.turnId && message.turnId === session.turnId) ? answerParts(message.text) : [];
    return <Fragment key={`message-${message.id}`}>{!hidden && <article className={`message ${message.role}${message.role === "notice" && message.outcome === "completed" ? " info" : ""}`}
      data-tone={message.role === "notice" ? outcomeLabel(message.outcome).tone : undefined} aria-label={message.role === "user" ? "User prompt" : undefined} data-conversation-anchor={promptAnchors.get(message.id)} tabIndex={message.role === "user" ? -1 : undefined}>
        <header><strong>{message.role === "user" ? "You" : message.role === "assistant" ? "Moguri" : "Session"}</strong><MessageTime at={message.timestamp} />{message.outcome && message.role !== "assistant" && <StatusBadge className="outcome" status={outcomeLabel(message.outcome)} />}
          {message.role !== "notice" && <CopyButton className="message-copy" title="Copy message" label={`Copy ${message.role === "user" ? "sent prompt" : "message"} ${message.id}`} text={message.text} />}</header>
        {shownText && <div className="markdown">{proposals.some((part) => part.type !== "text") ? proposals.map((part, index) => part.type === "text" ? rich(part.text, index) :
          part.type === "setting" ? <SettingChangeCard key={index} id={`${message.id}:${index}`} sdk={client} snapshot={snapshot} proposal={part.proposal} /> :
            part.type === "mcp" ? <McpServerProposalCard key={index} proposal={part.proposal} /> : <InvalidProposalNote key={index} reason={part.reason} />) : rich(shownText)}</div>}
        {message.reasoning && !entries.some((entry) => entry.messageId === message.id && entry.kind === "thought") && <details><summary>Provider-exposed reasoning</summary><div className="reasoning markdown"><Suspense fallback={<p>{message.reasoning}</p>}><RichMessage text={message.reasoning} repository={repository} openLink={openLink} settingsLinks /></Suspense></div></details>}
        {message.attachments?.some((attachment) => attachment.kind === "image") && <div className="message-images">{message.attachments.filter((attachment) => attachment.kind === "image").map((attachment) => <AttachmentChip sdk={client} sessionId={session.id} attachment={attachment} key={attachment.id} onOpenChange={modal} />)}</div>}
        {message.attachments?.filter((attachment): attachment is Extract<typeof attachment, { kind: "html" }> => attachment.kind === "html")
          .map((attachment) => <InteractiveHtml key={attachment.id} sdk={client} sessionId={session.id} attachment={attachment} />)}
        {message.attachments?.some((attachment) => attachment.kind !== "image" && attachment.kind !== "html") && <div className="message-documents attachment-list">{message.attachments.filter((attachment) => attachment.kind !== "image" && attachment.kind !== "html").map((attachment) => <AttachmentChip sdk={client} sessionId={session.id} attachment={attachment} key={attachment.id} onOpenChange={modal} />)}</div>}
      </article>}{answers.get(message.id)?.map((entry) => <AnsweredQuestion key={entry.id} entry={entry} />)}</Fragment>;
  };
  return <><div className="conversation-history">
    <TimelineJumps first={(view.pastStart || start > 0) && navigation.some((entry) => entry.kind === "prompt")} away={view.away} unseen={view.unseen} toFirst={() => { setHistoryStart(0); view.toStart(); }} toEnd={view.toEnd} />
    <div ref={view.scroll} className={`timeline${empty ? " timeline-empty" : ""}`} role="log" aria-label={label} tabIndex={-1} onScroll={view.onScroll}><div ref={view.content} className="timeline-content">
    {empty && <div className="session-empty"><img className="welcome-mascot small" src={mascot} alt="Moguri face and bat-wing mascot" /><h2>{session.kind === "metachat" ? "Make Moguri work for you" : askMoguri ? "Ask Moguri anything" : `What are we working on${snapshot.settings.values.user?.name ? `, ${snapshot.settings.values.user.name}` : ""}?`}</h2><p>{session.kind === "metachat" ? "Discuss settings or request a change. You review every exact proposal before it applies." : askMoguri ? "Ask about features, setup or a problem. Moguri answers from its bundled docs and code. Pick a starter to draft a prompt." : session.projectId || session.repositories ? <>Ask a question, explore {session.repositories ? "these repositories" : "this project"}, or make a change.<br />{automaticApprovalsEnabled(session.controls) ? "Tools and commands are approved automatically within hard policy." : "Approve an action once, or remember it for later."}</> : "Ask a question without a workspace. Files, commands and repository memory are unavailable."}</p><div className="empty-contract"><span>{session.kind === "metachat" ? "Reviewed proposals" : askMoguri ? "Moguri docs and code" : session.projectId || session.repositories ? `${envLabel(session.controls.env)} execution` : "No workspace access"}</span>{session.repositories && <span>{session.repositories.length} captured repositories</span>}<span>{session.controls.autonomy === "Manual" ? "Manual approvals" : session.controls.autonomy}</span><span>Durable history</span></div>
      {askMoguri && <AskMoguriStarters choose={(prompt) => { editor.edit(prompt); document.getElementById(`prompt-${session.id}`)?.focus(); }} reviewPrompts={reviewPrompts} />}</div>}
    {start > 0 && (historyStart !== null || !recent.filling) && <button className="load-history" onClick={() => setHistoryStart(Math.max(0, start - HISTORY_PAGE))}>Show earlier messages ({start})</button>}
    {commands.length > commandLimit && <button className="load-history" onClick={() => setCommandLimit((value) => value + 10)}>Show earlier command responses</button>}
    {activity.activity?.nextBefore !== null && activity.activity?.nextBefore !== undefined && <button className="load-history" disabled={activity.earlierLoading} onClick={() => void activity.loadEarlier()}>Show earlier activity</button>}
    {activity.error && <Alert as="p" className="inline-error activity-read-error" role="alert">{activity.error}</Alert>}
    {rows.map((row) => {
      if (row.kind === "command") return <CommandMessage key={row.id} sdk={client} execution={row.execution}
        stop={() => void run(() => client.command({ type: "session.stop", sessionId: session.id }))} />;
      const { turnId, messages } = row;
      const first = messages[0]?.role === "user" ? messages[0] : null;
      const operations = entries.filter((entry) => entry.turnId === turnId && entry.kind !== "model");
      const parts: Array<{ sequence: number; message?: PublicMessage; operation?: ActivityEntry }> = [
        ...messages.filter((message) => message.id !== first?.id && (message.role !== "tool" || message.attachments?.length || reportDraft(message)))
          .map((message) => ({ sequence: positions.get(message.id) ?? Number.MAX_SAFE_INTEGER, message })),
        ...operations.map((operation) => ({ sequence: operation.sequence, operation })),
      ];
      parts.sort((a, b) => a.sequence - b.sequence || Number(Boolean(b.operation)) - Number(Boolean(a.operation)));
      return <div className="conversation-turn" key={JSON.stringify([client.profileId, session.id, turnId])} data-turn-id={turnId}>
        {first && renderMessage(first)}
        <section className="response-turn" aria-label="Assistant response">
          {parts.map((part) => part.operation ? <ActivityRow sdk={client} entry={part.operation} version={activity.activity?.sequence ?? 0} key={part.operation.id} /> : part.message ? renderMessage(part.message) : null)}
          {messages.some((message) => message.role === "tool") && activity.loading && <p className="fine-print" role="status">Loading retained operations...</p>}
          {session.turnId === turnId && !activity.error && <CurrentActivity generating entries={(activity.activity?.current ?? []).filter((entry) => entry.turnId === turnId)} hasMore={(activity.activity?.currentCount ?? 0) > (activity.activity?.current.length ?? 0)} />}
          {messages[0]?.turnId && session.turnId !== turnId && <TurnActions sdk={client} sessionId={session.id} turnId={turnId} info={snapshot.sessionTelemetry?.[session.id]?.turns.find((info) => info.turnId === turnId)}
            decision={snapshot.routings.findLast((routing) => routing.sessionId === session.id && routing.turnId === turnId)?.decision}
            canCopy={messages.some((message) => message.role === "assistant" && Boolean(message.text.trim()))} />}
        </section>
      </div>;
    })}
    {entries.some((entry) => entry.turnId === null) && <section className="session-activities" aria-label="Session actions"><h2>Session actions</h2>
      {entries.filter((entry) => entry.turnId === null).map((entry) => <ActivityRow sdk={client} entry={entry} version={activity.activity?.sequence ?? 0} key={entry.id} />)}
      {!activity.error && <CurrentActivity entries={(activity.activity?.current ?? []).filter((entry) => entry.turnId === null)} hasMore={(activity.activity?.currentCount ?? 0) > (activity.activity?.current.length ?? 0)} />}
    </section>}
    {session.queue.filter((item) => item.delivery === "steer" && item.targetTurnId === session.turnId && !item.command).map((item) =>
      <article className="message user pending-input" key={item.id} aria-label="Live message">
        <header><strong>You</strong><span>Live input</span></header>
        <p className="fine-print" role="status">Acknowledged. The agent will read this at its next safe boundary.</p>
        <div className="pending-input-text">{item.text}</div>
        {item.attachments.length > 0 && <div className="attachment-list">{item.attachments.map((attachment) =>
          <span key={attachment.id}>{attachment.path}</span>)}</div>}
      </article>)}
    {sentInput && <div className="conversation-turn sent-input" aria-busy="true">
      <article className="message user" aria-label="User prompt">
        <header><strong>You</strong><MessageTime at={sentInput.at} /></header>
        {sentInput.text && <div className="markdown"><p>{sentInput.text}</p></div>}
        {sentInput.attachments.length > 0 && <div className="attachment-list">{sentInput.attachments.map((attachment) =>
          <span key={attachment.id}>{attachment.path}</span>)}</div>}
      </article>
      <section className="response-turn" aria-label="Assistant response"><span className="sr-only" role="status">{sentInput.status}</span><CurrentActivity generating entries={[]} /></section>
    </div>}
    <SessionWaits sdk={client} sessionId={session.id} snapshot={snapshot} run={run} />
    <GhostPrompts sdk={client} session={session} snapshot={snapshot} run={run} />
  </div>
  </div>{(navigation.length > 0 || rewind) && <ConversationNavigation entries={navigation} viewport={view.scroll} renderedFrom={start} label={navigationLabel}
    rewind={rewind ? { sdk: client, session, snapshot } : undefined} modal={modal} onNavigate={(entry) => {
    view.stopFollowing(); setHistoryStart(Math.min(start, entry.messageIndex));
  }} />}</div></>;
}
function ClientDiagnostics({ client }: { client: MoguriClient }) {
  const [startup, setStartup] = useState<DesktopStartupStatus | null>(null), [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    void window.moguri.startupStatus().then((value) => { if (active) setStartup(value); })
      .catch((failure: unknown) => { if (active) setError(failure instanceof Error ? failure.message : "Native startup timings are unavailable."); });
    return () => { active = false; };
  }, []);
  const text = JSON.stringify({ desktopStartup: startup, clientRequests: client.getRequestTimings() }, null, 2);
  return <details><summary>Client request timings</summary>
    <p className="fine-print">Last 50 SDK requests for this profile client. Headers and body are transport timings, not server CPU or model time. No input, paths, credentials or payloads are retained here.</p>
    {error && <Alert as="p" role="alert">{error}</Alert>}
    <CopyButton label="Copy client request timings" text={text} /><pre>{text}</pre>
  </details>;
}
function ContextPanel({ panel, session, project, events, client, run, snapshot, sideId, selectSide, onDirty, onSlash, editorFor, nativeAllowed, visible = true, terminalAutoStart = false, terminalShowAgent = false, onTerminalOpeningHandled, terminalCommand = null, onTerminalCommandHandled, chooseSession, modal, setupSandbox, openSettings, openSkills, openAutomations, initialWorkItemId, initialWorkFilters, initialRoundupFilters, chooseWork, openKanban, busy = false, openPullRequest }: {
  panel: Panel; session?: Session; project?: Project; events: StoredEvent[]; client: MoguriClient; run: Run; snapshot: Snapshot | null; openKanban?: (projectId: string) => void;
  prUrl: string | null; sideId: string | null; selectSide: (id: string) => void; onDirty: (dirty: boolean) => void;
  onSlash: (session: Session, editor: DraftEditor, text: string) => Promise<void>; nativeAllowed: boolean; visible?: boolean; terminalAutoStart?: boolean; terminalShowAgent?: boolean; onTerminalOpeningHandled?: () => void;
  terminalCommand?: TerminalCommand | null; onTerminalCommandHandled?: (id: string) => void;
  editorFor: (session: Session) => DraftEditor;
  chooseSession: (id: string, ownership?: "agent") => Promise<void>; modal: (open: boolean) => void;
  setupSandbox: () => void; openSettings: (tab: SettingsTab) => void; openSkills?: (tab: SkillsTab) => void; openAutomations?: () => void;
  initialWorkItemId?: string | null; initialWorkFilters?: MyWorkFilters; initialRoundupFilters?: RoundupFilters; chooseWork?: (id: string) => void; busy?: boolean; openPullRequest?: (sessionId: string) => void;
}) {
  const [trace, setTrace] = useState(false);
  if (panel === "Dashboard" && snapshot) return <Suspense fallback={<p role="status">Loading dashboard...</p>}><Dashboard key={client.profileId} sdk={client} snapshot={snapshot} openSession={chooseSession} initialItemId={initialWorkItemId} initialFilters={initialWorkFilters} initialRoundupFilters={initialRoundupFilters} chooseReviewModel={() => openSettings("providers")} onDirty={onDirty} /></Suspense>;
  if (panel === "Terminal" && snapshot && session) return <Suspense fallback={<p role="status">Loading Ghostty...</p>}><SessionTerminal sdk={client} session={session} snapshot={snapshot} active={nativeAllowed} visible={visible} autoStart={terminalAutoStart} showAgent={terminalShowAgent} onAutoStartHandled={onTerminalOpeningHandled} command={terminalCommand} onCommandHandled={onTerminalCommandHandled} openAgent={(id) => chooseSession(id, "agent")} /></Suspense>;
  if (panel === "Attention" && snapshot) return <InboxWorkspace sdk={client} snapshot={snapshot} editorFor={editorFor} busy={busy} onDirty={onDirty} openPullRequest={openPullRequest ?? (() => {})} chooseSession={chooseSession} chooseWork={chooseWork} openTools={openSkills && (() => openSkills("Tools"))} openAutomations={openAutomations} chooseReviewModel={() => openSettings("providers")} />;
  if (!session) return <div className="panel-empty"><Icon name={panel} /><h2>Your session context</h2><p>Open a session to see its {panel.toLowerCase()}. This panel follows the conversation in the main pane.</p></div>;
  const workspaceScope = JSON.stringify([client.profileId, session.id, session.controls.env, session.workspaceId, project?.path, session.homeRoot,
    session.repositories?.map((binding) => [binding, snapshot?.projectConfigurations.find((configuration) => configuration.projectId === binding.projectId)]),
    snapshot?.projectConfigurations.find((value) => value.projectId === session.projectId), session.controls.env === "Remote" ? snapshot?.settings.values.remote : null,
    session.controls.env === "Sandbox" ? [session.sandboxWorkspaceId, snapshot?.sandboxWorkspaces?.find((value) => value.id === session.sandboxWorkspaceId)?.revision, snapshot?.settings.values.sandbox] : null]);
  if (!project && !session.repositories && ["Changes", "PR", "Code change"].includes(panel)) return snapshot && chatPullRequests(session, snapshot).length ? <LooseCodeChange sdk={client} session={session} snapshot={snapshot} /> : <div className="panel-empty"><Icon name="Files" /><h2>Choose an explicit repository</h2><p>Home files and approved commands do not require a project. Code changes and pull requests need a selected repository; chat commands can use an explicit git -C path or gh --repo owner/repo target.</p></div>;
  if (session.repositories && panel === "Work item") return <div className="panel-empty"><Icon name={panel} /><h2>Choose an individual repository chat</h2><p>This repository-specific panel is available in each member project's chat. Folder sessions can read, edit and run commands across their explicitly selected captured roots; no first repository was substituted.</p></div>;
  if (panel === "Insights") {
    const execution = snapshot?.executions.findLast((value) => value.sessionId === session.id);
    const nativeExecution = snapshot?.sandboxExecutions?.findLast((value) => value.sessionId === session.id);
    const nativeWorkspace = snapshot?.sandboxWorkspaces?.find((value) => value.id === session.sandboxWorkspaceId);
    const routing = snapshot?.routings.findLast((value) => value.sessionId === session.id);
    const workspace = session.controls.env === "Sandbox" ? nativeWorkspace?.stage?.workspace : session.controls.env === "Remote" ? snapshot?.projectConfigurations.find((value) => value.projectId === project?.id)?.values.remotePath : snapshot?.managedWorkspaces.find((value) => value.id === session.workspaceId)?.path ?? project?.path ?? session.homeRoot?.root;
    return <>
      <div className="context-binding"><strong>{title(session)}</strong><StatusBadge status={sessionStatusLabel(session.status)} /></div>
      <h2>Execution</h2><dl className="facts">
        <dt>Env</dt><dd>{session.localFinishing ? "Local finishing" : envLabel(session.controls.env)}</dd><dt>Boundary</dt><dd>{session.controls.env === "Remote" ? `SSH host ${execution?.target.name ?? snapshot?.settings.values.remote?.name ?? "(unconfigured)"}, not SendBox-isolated` : session.controls.env === "Sandbox" ? "SendBox native guest; private stage, not the Local source" : "Host execution, not isolated"}</dd>
        <dt>Model</dt><dd>{session.controls.modelId ?? "Not selected"}</dd><dt>Autonomy</dt><dd>{autonomyLabel(session.controls.autonomy)}</dd><dt>Budget</dt><dd>{session.controls.budget.kind === "limited" ? "Estimate-based session cap" : "Unlimited preference"}{snapshot?.budgetPolicy.limit ? " / profile hard cap" : ""}</dd>
      </dl>
      <details className="session-identity"><summary>Session identity and workspace</summary><dl className="facts">
        <dt>Session ID</dt><dd className="path"><code>{session.id}</code><CopyButton label="Copy session ID" text={session.id} /></dd>
        <dt>Short ID</dt><dd><code>{sessionShortId(session.id)}</code></dd>
        <dt>Project</dt><dd>{session.repositories?.map((binding) => binding.name).join(", ") ?? project?.name ?? "None (project-free)"}</dd><dt>Workspace</dt><dd className="path">{session.repositories?.map((binding) => binding.root.root).join("\n") ?? workspace ?? "Unavailable"}</dd>
        {session.repositories && <><dt>Branches</dt><dd>{session.repositories.map((binding) => <div key={binding.projectId}>{binding.name}: <code>{snapshot?.managedWorkspaces.find((value) => value.id === binding.workspaceId)?.branch ?? "original folder"}</code></div>)}</dd></>}
        {session.orchestrator && <><dt>Orchestrates</dt><dd>{snapshot?.projectFolders.find((folder) => folder.id === session.orchestrator!.projectFolderId)?.name ?? "A removed project group"}</dd></>}
        <dt>Profile</dt><dd>{snapshot?.profile?.name ?? client.profileId}</dd>
      </dl><p className="fine-print">Mention <code>:{sessionShortId(session.id)}</code> or the full ID in a composer to attach a reviewed public snapshot. An ID grants no execution or private-console access.</p></details>
      {snapshot && <SessionCoordinationPanel sdk={client} session={session} snapshot={snapshot} onDirty={onDirty} />}
      {routing && <details><summary>Kupo routing provenance</summary><dl className="facts"><dt>Status</dt><dd>{routing.status}</dd><dt>Workflow</dt><dd>{routing.plan?.pattern ?? "Not selected"}</dd>
        {routing.mode && <><dt>Mode</dt><dd>{kupoModeLabel(routing.mode, routing.plan && "mode" in routing.plan ? routing.plan.mode : undefined)}</dd></>}<dt>Classifier</dt><dd className="path">{routing.classifierModelId ?? "Not called (one eligible model)"}</dd>
        {routing.decision && <><dt>Decision time</dt><dd>{`${decisionLatency(routing.decision.latencyMs)} (${routing.decision.location} model)`}</dd></>}<dt>Draft / solver</dt><dd className="path">{routing.plan?.modelId ?? "No accepted plan"}</dd>
        {routing.plan?.pattern === "cascade" && <><dt>Gate / escalation</dt><dd className="path">{routing.plan.escalationId}</dd></>}
        {routing.plan?.pattern === "critique" && <><dt>Read-only critic</dt><dd className="path">{routing.plan.criticId}</dd></>}
        {routing.plan?.pattern === "council" && <><dt>Council reviewers</dt><dd className="path">{routing.plan.councilIds.join(", ")}</dd></>}
        <dt>Confidence / threshold</dt><dd>{routing.plan?.confidence ?? "Not classified"} / {routing.policy.minimumConfidence}</dd></dl>
        {routing.plan && <p>{routing.plan.reason}</p>}{routing.diagnostic && <Alert as="p" className="inline-error">{routing.diagnostic}</Alert>}<p className="fine-print">Model-supplied confidence is not calibrated probability or permission. Inspect per-call accounting below for actual dispatches; classifier output never becomes solver instructions.</p></details>}
      <KupoDecisionWarnings decision={routing?.decision} />
      {execution && <details><summary>Owned remote execution</summary><p className="path">{execution.id}</p><p>{execution.status} / cancellation {execution.cancellation} / {execution.cleanup}</p><p>{execution.diagnostic}</p><button disabled={Boolean(session.turnId)} onClick={() => void run(() => client.remote.reconcile(execution.id))}>Reconcile receipts</button></details>}
      {nativeExecution && <details><summary>Owned native execution</summary><p className="path">{nativeExecution.id}</p><p>{nativeExecution.status} / cancellation {nativeExecution.cancellation} / {nativeExecution.cleanup}</p><p>Model root: {nativeExecution.root ?? "null, project-free"}. Source changes require separate actual-user publication in Sandbox.</p>{nativeExecution.diagnostic && <Alert as="p" tone="warning" className="settings-warning">{nativeExecution.diagnostic}</Alert>}</details>}
      <details><summary>Startup control sources</summary><pre>{JSON.stringify(session.defaults ?? { source: "legacy explicit session controls" }, null, 2)}</pre><p className="fine-print">These sources were recorded when the session was created. Changing defaults does not rewrite this session.</p></details>
      <SessionTurnTotals turns={Object.values(snapshot?.sessionTelemetry?.[session.id]?.turns ?? {})} />
      {snapshot && <SessionBudgetSummary sdk={client} snapshot={snapshot} session={session} />}
      <p className="fine-print">Copilot entitlement and billing are account-specific. Missing telemetry is not zero. Active-generation throughput is not measured in this checkpoint.</p>
      {session.usage.length > 0 && <details><summary>Per-call accounting</summary>{session.usage.map((usage) => <div className="call-record" key={usage.stepId}><strong>{usage.modelId}</strong><small>{usage.role} / {usage.outcome}</small><span>{usage.totalTokens === null ? "Tokens unavailable" : `${number(usage.totalTokens)} tokens (${usage.quality})`}</span></div>)}</details>}
      <button className="trace-toggle" onClick={() => setTrace((value) => !value)}>{trace ? "Hide" : "Show"} recent event trace</button>
      {trace && <div className="event-trace"><ClientDiagnostics client={client} /><p className="fine-print">Most recent 200 received events, filtered to this session.</p>{events.filter((event) => event.session_id === session.id).map((event) => <details key={event.id}><summary>#{event.seq} {event.event_type}</summary><pre>{JSON.stringify(event, null, 2)}</pre></details>)}</div>}
      {session.lastError && <Alert as="p" className="inline-error">{session.lastError}</Alert>}
    </>;
  }
  if (panel === "Browser") return nativeAllowed ? <BrowserPanel sdk={client} session={session} openSettings={() => openSettings("stainless")} /> : <p className="fine-print">Preview hidden while another surface is active.</p>;
  if (panel === "Files") return <FilesPanel key={workspaceScope} sdk={client} session={session} />;
  if (panel === "Plan" && snapshot) return <PlanPanel sdk={client} session={session} snapshot={snapshot} workspaceScope={workspaceScope} onDirty={onDirty} modal={modal} openKanban={openKanban} />;
  if (panel === "Side chat" && snapshot) return <SideChat sdk={client} parent={session} snapshot={snapshot} selectedId={sideId} select={selectSide} onSlash={onSlash} editorFor={editorFor} onDirty={onDirty}
    openSettings={openSettings} modal={modal} renderTranscript={(side) => <Timeline key={JSON.stringify([client.profileId, side.id])} session={side} editor={editorFor(side)} snapshot={snapshot} run={run} client={client} modal={modal} label="Side chat transcript" navigationLabel="Side chat turns" rewind={false} />}
    renderQueue={(side) => <Queue key={JSON.stringify(["queue", client.profileId, side.id])} session={side} snapshot={snapshot} command={(command) => run(() => client.command(command))} client={client} modal={modal} />} />;
  if (["Code change", "PR", "Changes"].includes(panel) && snapshot) return <CodeChangePane key={`${client.profileId}:${session.id}`} sdk={client} session={session} snapshot={snapshot} onDirty={onDirty} chooseSession={chooseSession} openSettings={() => openSettings("github")} chooseReviewModel={() => openSettings("providers")}
    changes={(repository) => session.controls.env !== "Sandbox" ? <ChangesPanel key={`${workspaceScope}:${repository ?? ""}`} sdk={client} session={session} repository={repository} /> : <SandboxPanel sdk={client} snapshot={snapshot} session={session} onDirty={onDirty} setup={setupSandbox} sessionOnly />} />;
  if (panel === "Work item" && snapshot) return <section aria-label="Session work item" data-session-id={session.id}><p className="fine-print">{title(session)}</p><SessionGitHub sdk={client} session={session} snapshot={snapshot} kind="issue" onDirty={onDirty} chooseSession={chooseSession} /></section>;
  return <p>Choose a supported panel.</p>;
}
function TerminalCloseReview({ sdk, cancel, confirm }: { sdk: MoguriSdk; cancel: () => void; confirm: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const confirmed = useRef(false);
  const [remember, setRemember] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("");
  useEffect(() => { ref.current?.showModal(); }, []);
  const hide = async () => {
    setBusy(true); setError("");
    try {
      if (remember) {
        const settings = sdk.settings.get();
        if (!settings) throw new Error("Reconnect before saving the terminal-close preference.");
        await sdk.settings.update({ ...settings.values, interactions: { ...settings.values.interactions, confirmTerminalClose: false } }, settings.revision);
      }
      confirmed.current = true;
      ref.current?.close();
      confirm();
    } catch (error) { setError(error instanceof Error ? error.message : "The preference could not be saved. The terminal pane remains open."); }
    finally { setBusy(false); }
  };
  return <dialog ref={ref} className="workspace-dialog terminal-close-review" aria-label="Close terminal pane" onClose={() => { if (!confirmed.current) cancel(); }} onCancel={(event) => { if (busy) event.preventDefault(); }}>
    <header><h2>Hide terminal pane?</h2><button className="icon-button" type="button" aria-label="Cancel closing terminal pane" disabled={busy} onClick={() => ref.current?.close()}><Icon name="Close" /></button></header>
    <p>Your consoles keep running. Use the terminal's X button to terminate a console without this confirmation.</p>
    <label className="check-setting"><input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} />Do not ask me again when closing terminal</label>
    {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}
    <footer><button type="button" disabled={busy} onClick={() => ref.current?.close()}>Keep open</button><button className="primary" type="button" disabled={busy} onClick={() => void hide()}>Hide terminal</button></footer>
  </dialog>;
}
function CommandPalette({ actions, close }: { actions: { name: string; action: () => Promise<void> }[]; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState(""), search = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    ref.current?.showModal(); search.current?.focus();
    return () => { requestAnimationFrame(() => { if (previous?.isConnected && (!document.activeElement || document.activeElement === document.body)) previous.focus({ preventScroll: true }); }); };
  }, []);
  const matches = actions.filter((action) => action.name.toLowerCase().includes(query.trim().toLowerCase()));
  return <dialog ref={ref} className="command-palette" aria-label="Commands" onClose={close}><header><h2>Commands</h2><button className="icon-button" aria-label="Close commands" title="Close (Esc)" onClick={() => ref.current?.close()}><Icon name="Close" /></button></header>
    <input ref={search} type="search" aria-label="Find a command" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Find a command..." />
    <div>{matches.map((action) => <button key={action.name} onClick={() => { close(); void action.action(); }}><span>{action.name}</span><Icon name="ChevronRight" /></button>)}
      {!matches.length && <p className="command-palette-empty" role="status">No command matches “{query.trim()}”.</p>}</div>
  </dialog>;
}
