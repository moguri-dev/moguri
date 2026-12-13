import { sessionPullRequestUrls, type Session, type Snapshot } from "@moguri-dev/sdk";

/** The `owner/name` GitHub repository a chat's bare references (`#12`, a commit hash, a CI run) belong to, when Moguri knows it. */
export function sessionRepository(session: Session, snapshot: Pick<Snapshot, "issues" | "managedWorkspaces" | "changeSets" | "projects" | "projectConfigurations">): string | null {
  for (const url of sessionPullRequestUrls(session, snapshot)) {
    const match = url.match(/^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/\d+/);
    if (match) return match[1]!;
  }
  return session.projectId ? snapshot.issues.find((issue) => issue.projectId === session.projectId && issue.github)?.github?.repo ?? null : null;
}

export interface ReferenceMatch { index: number; length: number; url: string }
const repositoryName = "[A-Za-z0-9][A-Za-z0-9-]{0,38}/[A-Za-z0-9_.-]{1,100}";
const patterns: { pattern: RegExp; url: (match: RegExpExecArray, repository: string | null) => string | null; group?: number }[] = [
  // owner/name#12
  { pattern: new RegExp(`(?<![\\w/.-])(${repositoryName})#(\\d{1,9})(?!\\w)`, "g"), url: (match) => `https://github.com/${match[1]}/issues/${match[2]}` },
  // CI run 123456789, optionally with its job
  { pattern: /(?<![\w-])(?:CI |workflow |Actions )?run\s+#?(\d{6,20})(?:\s*,?\s*job\s+#?(\d{6,20}))?(?!\w)/gi,
    url: (match, repository) => repository ? `https://github.com/${repository}/actions/runs/${match[1]}${match[2] ? `/job/${match[2]}` : ""}` : null },
  // PR 12, pull request #12, issue 12, #12. GitHub redirects /issues/N to the pull request when N is one.
  { pattern: /(?<![\w/#&-])(?:(?:PR|pull request|issue)\s+#?|#)(\d{1,9})(?![\w-])/gi, url: (match, repository) => repository ? `https://github.com/${repository}/issues/${match[1]}` : null },
  // A commit hash: 7 to 40 hex characters with at least one letter and one digit.
  { pattern: /(?<![\w/.#-])(?=[0-9a-f]*[a-f])(?=[0-9a-f]*\d)([0-9a-f]{7,40})(?![\w-])/g, url: (match, repository) => repository ? `https://github.com/${repository}/commit/${match[1]}` : null },
];

/** Every GitHub reference in one run of plain text, left to right and never overlapping. */
export function referenceMatches(text: string, repository: string | null): ReferenceMatch[] {
  const found: ReferenceMatch[] = [];
  for (const { pattern, url } of patterns) {
    pattern.lastIndex = 0;
    for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
      const target = url(match, repository), index = match.index, length = match[0].length;
      if (target && !found.some((other) => index < other.index + other.length && other.index < index + length)) found.push({ index, length, url: target });
    }
  }
  return found.sort((left, right) => left.index - right.index);
}

interface MarkdownNode { type: string; value?: string; url?: string; children?: MarkdownNode[] }
/**
 * Remark plugin: turns pull request, issue, commit and CI run mentions into links to GitHub. Text that is already a link, a
 * code block or raw HTML is left alone; inline code becomes a link only when the whole span is one reference (`abc1234`).
 */
export function remarkReferenceLinks({ repository }: { repository: string | null }) {
  const visit = (node: MarkdownNode): void => {
    if (!node.children || node.type === "link" || node.type === "linkReference") return;
    node.children = node.children.flatMap((child): MarkdownNode[] => {
      if (child.type === "inlineCode" && typeof child.value === "string") {
        const [whole] = referenceMatches(child.value, repository);
        return whole && whole.index === 0 && whole.length === child.value.length ? [{ type: "link", url: whole.url, children: [child] }] : [child];
      }
      if (child.type !== "text" || typeof child.value !== "string") { visit(child); return [child]; }
      const value = child.value, matches = referenceMatches(value, repository);
      if (!matches.length) return [child];
      const parts: MarkdownNode[] = [];
      let position = 0;
      for (const match of matches) {
        if (match.index > position) parts.push({ type: "text", value: value.slice(position, match.index) });
        parts.push({ type: "link", url: match.url, children: [{ type: "text", value: value.slice(match.index, match.index + match.length) }] });
        position = match.index + match.length;
      }
      if (position < value.length) parts.push({ type: "text", value: value.slice(position) });
      return parts;
    });
  };
  return (tree: MarkdownNode) => visit(tree);
}
