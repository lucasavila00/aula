import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { defineConfig, type Plugin } from "vitest/config";

import { aulaFiles } from "./packages/aula/src/node.ts";

// One Vitest run from the workspace root over every aula package. Mocks are forbidden
// (oxlint.config.ts): tests pass plain fake DIY capabilities.
//
// Three projects. "node": every test in Node, with the engine loaded before each file. "dom": the
// render tests of the app (`*.dom.test.ts`, #1049) in happy-dom, a DOM with no browser; they do
// not use the engine, so they do not load it. "narration": the long tests that run the voice
// model. `pnpm test vitest` runs the three projects in one run, so the long narration files share
// the workers with the other files; `--project narration` runs only them. The list is here, not
// in a CLI `--exclude`: a project keeps its own `exclude`, so the CLI flag does not remove a file
// from a project.
const DOM_TESTS = "packages/*/**/*.dom.test.ts";
const NARRATION_TESTS = [
  "packages/aula-cli/test/reproducibility.test.ts",
  "packages/aula-cli/test/check-pool.test.ts",
  "packages/dev-scripts/test/same-times.test.ts",
  "packages/dev-scripts/test/clock-is-speech.test.ts",
  "packages/dev-scripts/test/estimate-rate.test.ts",
  "packages/dev-scripts/test/music-level.test.ts",
  "packages/dev-scripts/test/true-peak.test.ts",
  "packages/dev-scripts/test/cue-pool.test.ts",
  "packages/dev-scripts/test/phonon.test.ts",
  "packages/dev-scripts/test/sound-margins.test.ts",
];
// The engine of the tests, for the authoring API (`runEngine()`). An absolute path: the
// vitest.config.ts of each package folder is this config too, and knip resolves it from there.
const ENGINE_SETUP = fileURLToPath(new URL("packages/dev-scripts/engine-setup.ts", import.meta.url));
const EXCLUDE = ["**/node_modules/**", "packages/web-tests/**", "**/dist/**", "**/.claude/**"];

/** An import with `?raw` is the text of its file, as in the app's Vite build: the app imports the
 * source of aula's mark so (`aula-engine/mark.svg?raw`, #1532). Before `aulaFiles()`, which
 * would make it an `Asset`. */
function rawText(): Plugin {
  return {
    name: "raw-text",
    enforce: "pre",
    load(id) {
      const [file, query] = id.split("?");
      return query === "raw" && file != null ? `export default ${JSON.stringify(readFileSync(file, "utf8"))};` : null;
    },
  };
}

export default defineConfig({
  // The workspace root, also when Vitest runs in a package folder: there the package's
  // vitest.config.ts re-exports this config, so a test file runs with the same projects, setups and
  // plugins as from the root.
  root: import.meta.dirname,
  // An import of a file that a scene loads (`import logo from "./logo.svg"`) is its `Asset`, as in
  // a kit's Vitest (`@beff/aula/node`): a test imports a chapter as the CLI does.
  plugins: [rawText(), aulaFiles()],
  test: {
    exclude: EXCLUDE,
    // A test or a hook that hangs fails with its name in the log. A slow test sets its own, larger
    // timeout.
    testTimeout: 5_000,
    hookTimeout: 10_000,
    teardownTimeout: 10_000,
    // Each worker keeps its modules from file to file (Vitest's "Improving Performance" guide):
    // the engine, the G2P data and MathJax load one time for each worker, not for each file
    // (packages/dev-scripts/test-engine.ts; the first formula loads MathJax).
    isolate: false,
    projects: [
      {
        extends: true,
        test: {
          name: "node",
          include: ["packages/*/**/*.test.ts", "projects/**/*.test.ts", "fixtures/**/*.test.ts"],
          exclude: [...EXCLUDE, DOM_TESTS, ...NARRATION_TESTS],
          setupFiles: [ENGINE_SETUP],
        },
      },
      {
        extends: true,
        test: {
          // The example kit, with the setup module of a user's kit (docs/agents/kits.md, "Tests").
          name: "kit",
          root: "examples/example-kit",
          include: ["test/**/*.test.ts"],
          setupFiles: ["@beff/aula/vitest"],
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
          setupFiles: [ENGINE_SETUP],
        },
      },
    ],
  },
});
