// The browser build of esbuild names the global object `self`, which a bare V8 context does not have.
// scripts/build-files.ts puts this export in place of the name in the whole bundle.

export const self = globalThis;
