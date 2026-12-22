import { host } from "./host.ts";
import { createContext, useContext, useEffect, useMemo, useState, type ComponentProps } from "react";
import { createPortal } from "react-dom";
import { mediaBlob, workspaceMediaPath } from "./workspace-media.ts";
import { remarkReferenceLinks } from "./reference-links.ts";
import Markdown, { type ExtraProps } from "react-markdown";
import remarkGfm from "remark-gfm";
import { CopyButton } from "./CopyButton.tsx";
import { Icon } from "./Icon.tsx";
import { Tooltip } from "./Tooltip.tsx";
import { movesTo, runnableCommand } from "./run-command.ts";
import { ImageViewer } from "./ImageViewer.tsx";
import { SettingsLinkContext } from "./settings-focus.ts";
import { parseSettingsLink, settingsLinkTitle } from "./settings-links.ts";

/** `external` is true when the user held Cmd/Ctrl (or middle-clicked): open in their default browser instead of Moguri's. */
export type OpenLink = (href: string, external: boolean) => void;
const OpenLinkContext = createContext<OpenLink | null>(null);
/** Reads an image or video from the session's own workspace. Absent outside a session's assistant messages. */
export type LoadMedia = (path: string) => Promise<{ mimeType: string; data: string }>;
const LoadMediaContext = createContext<LoadMedia | null>(null);
/** Told when an image opens in a dialog, which hides native views and holds shortcuts back. */
const ModalContext = createContext<((open: boolean) => void) | null>(null);
/** Types a command into this chat's user terminal and presses Enter. Absent where no session terminal exists; `pending` while an earlier Run has not reached the terminal. */
export type RunCommand = { run: (command: string) => void; pending: boolean };
const RunCommandContext = createContext<RunCommand | null>(null);
/** True where `#settings/...` links open Settings: Moguri's own chats. Text from GitHub or other outside sources never does. */
const SettingsLinksContext = createContext(false);
const codeText = (node: ExtraProps["node"]) => node?.children.map((child) => child.type === "text" ? child.value : "").join("") ?? "";

function RichLink({ href, children }: ComponentProps<"a"> & ExtraProps) {
  const openLink = useContext(OpenLinkContext);
  if (!openLink) throw new Error("The Markdown link has no owning open-link handler.");
  const openSettingsLink = useContext(SettingsLinkContext), settingsLink = useContext(SettingsLinksContext) && openSettingsLink ? parseSettingsLink(href) : null;
  if (settingsLink && openSettingsLink && href) return <a href={href} className="settings-link" title={`Opens Settings: ${settingsLinkTitle(settingsLink)}`}
    onClick={(event) => { event.preventDefault(); openSettingsLink(href); }}>{children}</a>;
  const open = (event: { preventDefault(): void; metaKey: boolean; ctrlKey: boolean }, external: boolean) => { event.preventDefault(); if (href) openLink(href, external || event.metaKey || event.ctrlKey); };
  return <a href={href} title={href ? `${href}\nClick opens it in Moguri's browser; ${host.primaryKey}+click opens your default browser.` : undefined}
    onClick={(event) => open(event, false)} onAuxClick={(event) => { if (event.button === 1) open(event, true); }}>{children}</a>;
}
function CodeBlock({ node, children, ...props }: ComponentProps<"pre"> & ExtraProps) {
  const code = node?.children.find((child) => child.type === "element" && child.tagName === "code");
  const value = code?.type === "element" ? codeText(code) : null;
  if (value === null) return <pre {...props}>{children}</pre>;
  const classes = code?.type === "element" ? code.properties.className : undefined;
  const language = Array.isArray(classes) ? classes.find((name): name is string => typeof name === "string" && name.startsWith("language-"))?.slice(9) : undefined;
  const runCommand = useContext(RunCommandContext), command = runCommand ? runnableCommand(language, value) : null, folder = command ? movesTo(command) : null;
  const runHint = runCommand?.pending ? "Waiting for the previous command to reach the terminal" : `Runs in this chat's terminal as if you typed it${folder ? `, and moves that terminal to ${folder}` : ""}.`;
  return <figure className="code-block">
    <figcaption><span className="code-language">{language || "Code"}</span>
      {command && runCommand && <Tooltip content={runHint}><button type="button" className="icon-button code-run" aria-label="Run in terminal"
        disabled={runCommand.pending} onClick={() => runCommand.run(command)}><Icon name="Play" /></button></Tooltip>}
      <CopyButton className="code-copy" label="Copy code block" text={value} source={value} />
      {folder && <span className="code-moves" role="note">Moves the terminal to <code>{folder}</code></span>}</figcaption>
    <pre {...props} tabIndex={0}>{children}</pre>
  </figure>;
}
/** An image or video the model referenced by its workspace path. Remote images are never fetched. */
function RichMedia({ src, alt }: ComponentProps<"img">) {
  const load = useContext(LoadMediaContext), modal = useContext(ModalContext), media = useMemo(() => workspaceMediaPath(typeof src === "string" ? src : undefined), [src]);
  const [url, setUrl] = useState<string | null>(null), [failure, setFailure] = useState(""), [open, setOpen] = useState(false);
  useEffect(() => {
    if (!load || !media) return;
    let current = true, created: string | null = null;
    setUrl(null); setFailure("");
    load(media.path).then((file) => {
      if (!current) return;
      created = URL.createObjectURL(mediaBlob(file.data, file.mimeType)); setUrl(created);
    }, (error: unknown) => { if (current) setFailure(error instanceof Error ? error.message : "The file couldn't be read."); });
    return () => { current = false; if (created) URL.revokeObjectURL(created); };
  }, [load, media?.path]);
  const viewing = open && url !== null;
  useEffect(() => { if (!viewing) return; modal?.(true); return () => modal?.(false); }, [viewing, modal]);
  if (!load || !media) return <span>[Image omitted: {alt || "remote image"}]</span>;
  if (failure) return <span className="inline-media-failure" role="note">[{media.path} couldn't be shown: {failure}]</span>;
  if (!url) return <span className="inline-media-loading" role="status">Loading {media.path}…</span>;
  return media.kind === "video" ? <video className="inline-media" src={url} controls preload="metadata" aria-label={alt || media.path} /> :
    <><button type="button" className="inline-media-open" aria-label={`Open image ${alt || media.path}`} onClick={(event) => { event.preventDefault(); event.stopPropagation(); setOpen(true); }}><img className="inline-media" src={url} alt={alt || media.path} /></button>
      {open && createPortal(<ImageViewer name={alt || media.path} label={`Image ${alt || media.path}`} source={url} close={() => setOpen(false)} />, document.body)}</>;
}
const components = { a: RichLink, pre: CodeBlock, img: RichMedia };

/** `repository` (`owner/name`) lets bare `#12`, commit hashes and CI runs link to GitHub. */
export default function RichMessage({ text, openLink, repository = null, loadMedia = null, modal = null, runCommand = null, settingsLinks = false }: { text: string; openLink: OpenLink; repository?: string | null; loadMedia?: LoadMedia | null; modal?: ((open: boolean) => void) | null; runCommand?: RunCommand | null; settingsLinks?: boolean }) {
  const plugins = useMemo(() => [remarkGfm, [remarkReferenceLinks, { repository }]] as ComponentProps<typeof Markdown>["remarkPlugins"], [repository]);
  // Parsing is the expensive part of showing a message; every app update renders the visible messages again with the same text.
  const content = useMemo(() => <Markdown remarkPlugins={plugins} components={components}>{text}</Markdown>, [plugins, text]);
  return <OpenLinkContext.Provider value={openLink}><SettingsLinksContext.Provider value={settingsLinks}><LoadMediaContext.Provider value={loadMedia}><ModalContext.Provider value={modal}><RunCommandContext.Provider value={runCommand}>
    {content}</RunCommandContext.Provider></ModalContext.Provider></LoadMediaContext.Provider></SettingsLinksContext.Provider></OpenLinkContext.Provider>;
}
