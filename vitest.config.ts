import { readFileSync } from "node:fs";
import { relative } from "node:path";
import { fileURLToPath } from "node:url";

import { defineConfig, type Plugin, type TestProjectInlineConfiguration, type ViteUserConfig } from "vitest/config";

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

/** The Vitest config of the workspace, or, with `folder`, of the tests in that folder only: the
 * vitest.config.ts of a package folder is `testsIn(import.meta.dirname)`, so `pnpm vitest run` there
 * runs the package's tests, with the same projects, setups and plugins as from the root. */
export function testsIn(folder?: string): ViteUserConfig {
  const only = folder == null ? null : relative(import.meta.dirname, folder);
  const projects: TestProjectInlineConfiguration[] = [
    {
      extends: true,
      test: {
        name: "node",
        include:
          only == null
            ? ["packages/*/**/*.test.ts", "projects/**/*.test.ts", "fixtures/**/*.test.ts"]
            : [`${only}/**/*.test.ts`],
        exclude: [...EXCLUDE, DOM_TESTS, ...NARRATION_TESTS],
        setupFiles: [ENGINE_SETUP],
      },
    },
    {
      extends: true,
      test: {
        name: "dom",
        include: [only == null ? DOM_TESTS : `${only}/**/*.dom.test.ts`],
        environment: "happy-dom",
      },
    },
  ];
  const narration = NARRATION_TESTS.filter((file) => only == null || file.startsWith(`${only}/`));
  if (narration.length > 0) {
    projects.push({ extends: true, test: { name: "narration", include: narration, setupFiles: [ENGINE_SETUP] } });
  }
  if (only == null) {
    // The example kit, with its own config: the one of a user's kit (docs/agents/kits.md, "Tests").
    projects.push({
      extends: "examples/example-kit/vitest.config.ts",
      test: { name: "kit", root: "examples/example-kit", isolate: false },
    });
  }
  return defineConfig({
    // The workspace root, also when Vitest runs in a package folder.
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
      projects,
    },
  });
}

export default testsIn();
