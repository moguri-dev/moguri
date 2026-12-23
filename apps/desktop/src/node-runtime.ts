/** The Node.js program of the bundled `node` package, for require.resolve. On Windows its bin/node is an empty placeholder. */
export const nodeRuntimeModule = (platform: string): string => platform === "win32" ? "node/bin/node.exe" : "node/bin/node";
