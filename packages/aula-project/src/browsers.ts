// The browsers that aula's web app supports (#1051): one list for each bundle that a browser runs.
// The app's build (aula-player's vite.ts) lowers the syntax of the page and of its workers to it, and
// adds the polyfills that it needs (core-js, from `core-js-compat`). The bundler of the projects
// (index.ts) lowers their syntax to it. It is the browserslist query `last 2 years, not dead` of
// 2026-12, with fixed versions: the build does not change with the date.

/** The oldest version of each supported browser (the names of `core-js-compat`). */
export const BROWSERS = {
  chrome: "132",
  edge: "132",
  firefox: "134",
  safari: "18.2",
  ios: "18.2",
} as const;

/** The list as the targets of the bundler of the projects and of Vite's `build.target`, as `chrome132`. */
export const BROWSER_TARGETS: readonly string[] = Object.entries(BROWSERS).map(([name, version]) => name + version);
