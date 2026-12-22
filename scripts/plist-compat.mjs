import { registerHooks } from "node:module";

// GHSA-rwwr-mcmf-whxp needs plist 5.0.1 or later, which has named exports only. @electron/packager and the tools it
// loads still write `import plist from "plist"`, so their import resolves to a module that adds the default export.
// Delete this file, its import and the `plist` override once @electron/packager depends on plist 5 itself.
const withDefault = new URL("./plist-default-export.mjs", import.meta.url).href;
registerHooks({
  resolve(specifier, context, nextResolve) {
    return specifier === "plist" && context.parentURL?.includes("/node_modules/@electron/") ? { url: withDefault, format: "module", shortCircuit: true } : nextResolve(specifier, context);
  },
});
