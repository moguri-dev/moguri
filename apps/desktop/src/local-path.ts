/** Expands a leading `~` and strips quotes around a pasted path. Other characters, including spaces, are kept exactly. */
export function localPath(value: string, home = window.moguri?.homeDirectory ?? ""): string {
  const trimmed = value.replace(/^(['"])(.*)\1$/, "$2");
  if (!home) return trimmed;
  return trimmed === "~" ? home : trimmed.startsWith("~/") ? `${home.replace(/\/$/, "")}/${trimmed.slice(2)}` : trimmed;
}
