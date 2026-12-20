/** What the packaged app takes from the repository root. Everything else stays out, so a stray file or download can't ship. */
export const PACKAGED_ROOT = Object.freeze(["dist", "node_modules", "package.json", "LICENSE.md"]);

/** @electron/packager ignore patterns, matched against paths that start with "/" at the repository root. */
export const PACKAGE_IGNORE = Object.freeze([
  new RegExp(`^/(?!(?:${PACKAGED_ROOT.map((name) => name.replaceAll(".", "\\.")).join("|")})(?:/|$)).`),
  // Ask Moguri reads its copy of this source from Contents/Resources/moguri-reference.
  /^\/dist\/moguri-reference(?:\/|$)/,
  /^\/node_modules\/@moguri-dev\/sdk\/dist\/source(?:\/|$)/,
]);
