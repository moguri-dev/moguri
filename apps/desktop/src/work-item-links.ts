const workItemPattern = /https:\/\/(?:github\.com\/[\w.-]+\/[\w.-]+\/issues\/\d+|linear\.app\/[\w.-]+\/issue\/[A-Za-z][\w]*-\d+|[\w-]+\.atlassian\.net\/browse\/[A-Za-z][\w]*-\d+)(?=[^\w/-]|$)/g;
const workIntent = /\b(?:work(?:ing)?\s+on|fix(?:ing)?|implement(?:ing)?|solv(?:e|ing)|resolv(?:e|ing)|address(?:ing)?|tackl(?:e|ing)|handl(?:e|ing)|pick\s+up|tak(?:e|ing)\s+on|start(?:ing)?\s+on|clos(?:e|ing)|do)\b/i;

export type WorkItemLinkDecision = { kind: "none" } | { kind: "link"; url: string } | { kind: "ask"; urls: string[] };

export function promptWorkItemLinks(text: string): string[] {
  return [...new Set([...text.matchAll(workItemPattern)].map((match) => match[0]))];
}

/** A single work item named with a work verb links on its own; anything less certain asks the user first. */
export function workItemLinkDecision(text: string, linkedUrl: string | null | undefined, linkedId?: string | null): WorkItemLinkDecision {
  const urls = promptWorkItemLinks(text).filter((url) => url !== linkedUrl);
  if (!urls.length || promptWorkItemLinks(text).includes(linkedUrl ?? "")) return { kind: "none" };
  if (urls.length === 1 && !linkedUrl && !linkedId && workIntent.test(text)) return { kind: "link", url: urls[0]! };
  return { kind: "ask", urls };
}
