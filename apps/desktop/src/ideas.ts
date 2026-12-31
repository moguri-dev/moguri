import type { Idea, Project } from "@moguri-dev/sdk";

export type IdeasFilter = "open" | "started";
/** Oldest first, like a chat. */
export const shownIdeas = (ideas: readonly Idea[], filter: IdeasFilter, query: string, projectName: (id: string | null) => string): Idea[] => {
  const wanted = query.trim().toLowerCase();
  return ideas.filter((idea) => idea.status === filter && (!wanted || `${idea.text} ${projectName(idea.projectId)}`.toLowerCase().includes(wanted)))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
};
/** The projects an unfinished `@mention` right before the caret can become. */
export function mentionedProjects(text: string, caret: number, projects: readonly Project[]): { from: number; projects: Project[] } | null {
  const match = /(?:^|[\s(])@([\w./-]*)$/.exec(text.slice(0, caret));
  if (!match) return null;
  const typed = match[1]!.toLowerCase(), found = projects.filter((project) => project.name.toLowerCase().includes(typed.split("/").at(-1)!)).slice(0, 6);
  return found.length ? { from: caret - match[1]!.length - 1, projects: found } : null;
}
/** A project's name as a mention the service recognises: words only, so a name with spaces is assigned by the picker instead. */
export const projectMention = (project: Pick<Project, "name">): string | null => /^[\w-][\w.-]*$/.test(project.name) ? `@${project.name} ` : null;
