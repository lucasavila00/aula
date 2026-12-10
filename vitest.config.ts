import { defineConfig, type Plugin } from "vitest/config";

import { assetModule, isAssetFile } from "./packages/aula-core/src/asset.ts";

// One Vitest run from the workspace root over every aula package. Mocks are forbidden
// (.oxlintrc.json): tests pass plain fake DIY capabilities.
//
// Three projects. "node": every test in Node, with the engine loaded before each file. "dom": the
// render tests of the app (`*.dom.test.ts`, #1049) in happy-dom, a DOM with no browser; they do
// not use the engine, so they do not load it. "narration": the long tests that run the voice
// model; CI runs them in their own job (`pnpm test narration`), and `pnpm test vitest` runs the
// other two projects. The list is here, not in a CLI `--exclude`: a project keeps its own
// `exclude`, so the CLI flag does not remove a file from a project.
const DOM_TESTS = "packages/*/**/*.dom.test.ts";
const NARRATION_TESTS = [
  "packages/aula-cli-src/src/reproducibility.test.ts",
  "packages/aula-cli-src/src/check-pool.test.ts",
  "packages/dev-scripts/same-times.test.ts",
  "packages/dev-scripts/clock-is-speech.test.ts",
  "packages/dev-scripts/estimate-rate.test.ts",
  "packages/dev-scripts/music-level.test.ts",
  "packages/dev-scripts/true-peak.test.ts",
  "packages/dev-scripts/cue-pool.test.ts",
  "packages/dev-scripts/phonon.test.ts",
  "packages/dev-scripts/sound-margins.test.ts",
];
const EXCLUDE = ["**/node_modules/**", "packages/web-tests/**", "**/dist/**"];

/** An import of a file that a scene loads (`import logo from "./logo.svg"`) is its asset module, as
 * in every module loader of aula (`assetModule`): a test imports a chapter as the CLI does. */
const aulaFiles: Plugin = {
  name: "aula-files",
  enforce: "pre",
  load(id) {
    const file = id.split("?")[0] ?? id;
    return isAssetFile(file) ? assetModule(file) : null;
  },
};

export default defineConfig({
  plugins: [aulaFiles],
  test: {
    exclude: EXCLUDE,
    // A test or a hook that hangs fails with its name in the log. A slow test sets its own, larger
    // timeout.
    testTimeout: 5_000,
    hookTimeout: 10_000,
    teardownTimeout: 10_000,
    // Each worker keeps its modules from file to file (Vitest's "Improving Performance" guide):
    // the engine, the G2P data and MathJax load one time for each worker, not for each file
    // (`loadEngine`, `initG2p` and `loadTex` keep their promise).
    isolate: false,
    projects: [
      {
        extends: true,
        test: {
          name: "node",
          include: ["packages/*/**/*.test.ts", "projects/**/*.test.ts", "examples/**/*.test.ts"],
          exclude: [...EXCLUDE, DOM_TESTS, ...NARRATION_TESTS],
          // The engine loads on its first use (`loadEngine()`), not at its import.
          setupFiles: ["packages/dev-scripts/engine-setup.ts"],
        },
      },
      {
        extends: true,
        test: {
          name: "dom",
          include: [DOM_TESTS],
          environment: "happy-dom",
        },
      },
      {
        extends: true,
        test: {
          name: "narration",
          include: NARRATION_TESTS,
          setupFiles: ["packages/dev-scripts/engine-setup.ts"],
        },
      },
    ],
  },
});
