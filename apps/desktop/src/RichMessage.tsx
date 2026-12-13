import { createContext, useContext, useMemo, type ComponentProps } from "react";
import { remarkReferenceLinks } from "./reference-links.ts";
import Markdown, { type ExtraProps } from "react-markdown";
import remarkGfm from "remark-gfm";
import { CopyButton } from "./CopyButton.tsx";

/** `external` is true when the user held Cmd/Ctrl (or middle-clicked): open in their default browser instead of Moguri's. */
export type OpenLink = (href: string, external: boolean) => void;
const OpenLinkContext = createContext<OpenLink | null>(null);
const codeText = (node: ExtraProps["node"]) => node?.children.map((child) => child.type === "text" ? child.value : "").join("") ?? "";

function RichLink({ href, children }: ComponentProps<"a"> & ExtraProps) {
  const openLink = useContext(OpenLinkContext);
  if (!openLink) throw new Error("The Markdown link has no owning open-link handler.");
  const open = (event: { preventDefault(): void; metaKey: boolean; ctrlKey: boolean }, external: boolean) => { event.preventDefault(); if (href) openLink(href, external || event.metaKey || event.ctrlKey); };
  return <a href={href} title={href ? `${href}\nClick opens it in Moguri's browser; Cmd/Ctrl+click opens your default browser.` : undefined}
    onClick={(event) => open(event, false)} onAuxClick={(event) => { if (event.button === 1) open(event, true); }}>{children}</a>;
}
function CodeBlock({ node, children, ...props }: ComponentProps<"pre"> & ExtraProps) {
  const code = node?.children.find((child) => child.type === "element" && child.tagName === "code");
  const value = code?.type === "element" ? codeText(code) : null;
  if (value === null) return <pre {...props}>{children}</pre>;
  const classes = code?.type === "element" ? code.properties.className : undefined;
  const language = Array.isArray(classes) ? classes.find((name): name is string => typeof name === "string" && name.startsWith("language-"))?.slice(9) : undefined;
  return <figure className="code-block">
    <figcaption><span className="code-language">{language || "Code"}</span>
      <CopyButton className="code-copy" label="Copy code block" text={value} source={value} /></figcaption>
    <pre {...props} tabIndex={0}>{children}</pre>
  </figure>;
}
const components = {
  a: RichLink, pre: CodeBlock,
  img: ({ alt }: ComponentProps<"img">) => <span>[Image omitted: {alt || "remote image"}]</span>,
};

/** `repository` (`owner/name`) lets bare `#12`, commit hashes and CI runs link to GitHub. */
export default function RichMessage({ text, openLink, repository = null }: { text: string; openLink: OpenLink; repository?: string | null }) {
  const plugins = useMemo(() => [remarkGfm, [remarkReferenceLinks, { repository }]] as ComponentProps<typeof Markdown>["remarkPlugins"], [repository]);
  return <OpenLinkContext.Provider value={openLink}><Markdown remarkPlugins={plugins} components={components}>{text}</Markdown></OpenLinkContext.Provider>;
}
