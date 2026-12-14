import { attachmentTriggers, type AttachmentTrigger, type AttachmentTriggerPrefix, type Persona, type Project } from "@moguri-dev/sdk";

export type AttachmentPage = "menu" | "project" | "github" | "session";
export type AttachmentSource = "project" | "github" | "session" | "file" | "folder";
const GITHUB_FILE = /^[^/]+\/[^/]+\/.+/;

/** Rows of the Attach menu with labels and shortcut keys taken from the SDK trigger table. */
export const attachmentSourceOptions = (): { source: AttachmentSource; label: string; key: AttachmentTriggerPrefix }[] => [
  { source: "project", label: attachmentTriggers["&"], key: "&" },
  { source: "github", label: attachmentTriggers["#"], key: "#" },
  { source: "session", label: attachmentTriggers[":"], key: ":" },
  { source: "file", label: "Local file", key: "^" },
  { source: "folder", label: "Local folder", key: "^" },
];

/** The Attach picker page and prefilled fields an inline `&`, `#` or `:` trigger opens. `@` mentions a persona instead. */
export function attachmentShortcut(initial: Pick<AttachmentTrigger, "prefix" | "query"> | null | undefined, projects: Pick<Project, "id" | "name">[]):
  { page: AttachmentPage; projectId: string | undefined; path: string; url: string } {
  const open = (page: AttachmentPage, fields: { projectId?: string; path?: string; url?: string } = {}) => ({ page, projectId: fields.projectId, path: fields.path ?? ".", url: fields.url ?? "" });
  if (initial?.prefix === "#") return open("github", { url: initial.query });
  if (initial?.prefix === ":") return open("session");
  if (initial?.prefix !== "&") return open("menu");
  const named = projects.find((value) => initial.query === value.name || initial.query.startsWith(`${value.name}/`));
  if (named) return open("project", { projectId: named.id, path: initial.query.slice(named.name.length + 1) || "." });
  if (GITHUB_FILE.test(initial.query)) return open("github", { url: `&${initial.query}` });
  return open("project", { path: initial.query || "." });
}

/** Replace the `@partial` token at `trigger.start` with a complete `@handle ` mention. */
export const personaMentionText = (text: string, trigger: Pick<AttachmentTrigger, "start">, handle: string) => `${text.slice(0, trigger.start)}@${handle} `;

export function PersonaSuggestions({ personas, selected, id, choose }: { personas: Persona[]; selected: number; id: string; choose: (persona: Persona) => void }) {
  if (!personas.length) return <p className="persona-suggestions-empty fine-print" role="status">No matching personas. Add one with /personas.</p>;
  return <div id={id} className="attachment-session-suggestions persona-suggestions" role="listbox" aria-label="Personas">{personas.map((persona, index) =>
    <button type="button" role="option" id={`${id}-${index}`} tabIndex={-1} aria-selected={index === selected} key={persona.id} onClick={() => choose(persona)}>
      <strong>@{persona.handle}</strong><span>{persona.name}{persona.description && <small>{persona.description}</small>}</span>
    </button>)}</div>;
}
