const OWN = new Set(["/v1/snapshot", "/v1/commands", "/v1/command-receipt", "/v1/query", "/v1/query-cancel", "/v1/terminal", "/v1/voice", "/v1/application", "/v1/health"]);
/** What the service relays to a paired computer (D150). Its microphone, app and own hosts stay out of reach. */
const RELAYED = new Set(["/v1/snapshot", "/v1/commands", "/v1/command-receipt", "/v1/query", "/v1/query-cancel", "/v1/terminal", "/v1/health"]);
/** The service route a window request means, or null when the window may not call it. A relayed route answers for its own path, so its deadline is the same. */
export function serviceRoute(path: string): string | null {
  if (OWN.has(path)) return path;
  const relayed = /^\/v1\/hosts\/[A-Za-z0-9_-]{1,64}(\/v1\/[a-z-]+)$/.exec(path)?.[1];
  return relayed && RELAYED.has(relayed) ? relayed : null;
}
