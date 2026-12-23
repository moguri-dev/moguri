/** The Node.js program of the bundled `node` package, for require.resolve. On Windows its bin/node is an empty placeholder. */
export const nodeRuntimeModule = (platform: string): string => platform === "win32" ? "node/bin/node.exe" : "node/bin/node";

/**
 * PATH as a service started from a checkout should get it. npm puts node_modules/.bin first, and on Windows its `node` starts the placeholder
 * above, so no command or project script in Git Bash could run Node.
 */
export const withoutNpmPrograms = (path: string, platform: string): string => platform === "win32" ?
  path.split(";").filter((entry) => !/[\\/]node_modules[\\/]\.bin[\\/]?$/i.test(entry)).join(";") : path;
