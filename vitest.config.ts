import { readFileSync } from "node:fs";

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
    // (`loadEngine` and `initG2p` keep their promise; the first formula loads MathJax).
    isolate: false,
    // No garbage collection of WebAssembly code, as in the CLI (packages/aula-cli/src/cli.ts): in
    // Node 24 it can free an import wrapper twice when worker threads of a pool end while another
    // thread runs wasm, and the test process dies with SIGTRAP.
    execArgv: ["--no-wasm-code-gc"],
    projects: [
      {
        extends: true,
        test: {
          name: "node",
          include: ["packages/*/**/*.test.ts", "projects/**/*.test.ts", "fixtures/**/*.test.ts"],
          exclude: [...EXCLUDE, DOM_TESTS, ...NARRATION_TESTS],
          // The engine loads on its first use (`loadEngine()`), not at its import.
          setupFiles: ["packages/dev-scripts/engine-setup.ts"],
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
          setupFiles: ["packages/dev-scripts/engine-setup.ts"],
        },
      },
    ],
  },
});
