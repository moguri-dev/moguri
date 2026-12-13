/** The file types Moguri shows inline from a session's workspace (SDK D99 `session.media`). */
const IMAGE = /\.(png|jpe?g|gif|webp)$/i, VIDEO = /\.(mp4|webm|mov)$/i;

/**
 * The workspace-relative path a Markdown image points to, or null when it is anything else: a URL with a scheme, an
 * absolute path, a path that climbs out of the workspace, or a file type Moguri does not show inline.
 */
export function workspaceMediaPath(source: string | undefined): { path: string; kind: "image" | "video" } | null {
  if (!source) return null;
  let path: string;
  try { path = decodeURIComponent(source.split(/[?#]/, 1)[0]!); } catch { return null; }
  path = path.replace(/^\.\//, "");
  if (!path || path.length > 4096 || /^[a-z][a-z0-9+.-]*:/i.test(path) || path.startsWith("/") || path.startsWith("\\") || path.includes("\0") ||
    path.split(/[\\/]/).some((part) => part === "..")) return null;
  return IMAGE.test(path) ? { path, kind: "image" } : VIDEO.test(path) ? { path, kind: "video" } : null;
}

/** Bytes of a base64 string as a Blob, for an object URL the renderer can play. */
export function mediaBlob(data: string, mimeType: string): Blob {
  const raw = atob(data), bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let index = 0; index < raw.length; index++) bytes[index] = raw.charCodeAt(index);
  return new Blob([bytes], { type: mimeType });
}
