// The browsers that aula supports (#1051): one list for each bundle that a browser runs.
// The builds of the app (aula-player's vite.ts) and of the voice (aula-voice's scripts/bundle.ts) lower the syntax to it. The app
// also adds the polyfills that it needs (core-js, from `core-js-compat`). It is the browserslist query `last 2 years, not dead` of
// 2026-12, with fixed versions: the build does not change with the date.

/** The oldest version of each supported browser (the names of `core-js-compat`). */
export const BROWSERS = {
  chrome: "132",
  edge: "132",
  firefox: "134",
  safari: "18.2",
  ios: "18.2",
} as const;

/** The list as the targets of Vite's `build.target`, as `chrome132`. */
export const BROWSER_TARGETS: readonly string[] = Object.entries(BROWSERS).map(([name, version]) => name + version);
