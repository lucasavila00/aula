import { readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { defineConfig, type Plugin, type TestProjectInlineConfiguration, type ViteUserConfig } from "vitest/config";
import { BaseSequencer, type TestSpecification } from "vitest/node";

import { assetModule, isAssetFile } from "./packages/aula-engine/src/asset.ts";

/** In CI the runner has 4 cores and the main process does no test work: Vitest's default leaves
 * one core idle (`availableParallelism() - 1`), which makes the CPU-bound files a quarter slower.
 * Local runs keep one core for the editor. */
const CI_WORKERS = process.env["CI"] ? { maxWorkers: 4 } : {};

/** Starts the files with the largest declared timeout first, across every project: the default
 * sequencer sorts by project name first, so all long narration files ran before the long node
 * files, leaving workers idle at the end. The timeout says how slow a file is allowed to be; ties
 * go to the larger file. */
class SlowestFirstSequencer extends BaseSequencer {
  override async sort(files: TestSpecification[]): Promise<TestSpecification[]> {
    const cost = new Map(
      files.map((file) => {
        const text = readFileSync(file.moduleId, "utf8");
        let timeout = 5_000;
        for (const match of text.matchAll(/timeout:\s*([\d_]+)/gu)) {
          timeout = Math.max(timeout, Number((match[1] ?? "").replaceAll("_", "")));
        }
        return [file, timeout * 1_000_000 + statSync(file.moduleId).size] as const;
      }),
    );
    return [...files].sort((a, b) => {
      const groupOrder = a.project.config.sequence.groupOrder - b.project.config.sequence.groupOrder;
      if (groupOrder !== 0) return groupOrder;
      const slower = (cost.get(b) ?? 0) - (cost.get(a) ?? 0);
      if (slower !== 0) return slower;
      return a.project.name.localeCompare(b.project.name) || a.moduleId.localeCompare(b.moduleId);
    });
  }
}

// One Vitest run from the workspace root over every aula package. Mocks are forbidden
// (oxlint.config.ts): tests pass plain fake DIY capabilities.
//
// Three projects. "node": every test in Node; a test that runs the authoring API opens its own
// aula run (`await using run = await videoRun(await pageEngine())`). "dom": the
// render tests of the app (`*.dom.test.ts`, #1049) in happy-dom, a DOM with no browser; they do
// not use the engine, so they do not load it. "narration": the long tests that run the voice
// model. `pnpm test vitest` runs the three projects in one run, so the long narration files share
// the workers with the other files; `--project narration` runs only them. The list is here, not
// in a CLI `--exclude`: a project keeps its own `exclude`, so the CLI flag does not remove a file
// from a project.
const DOM_TESTS = ["packages/*/**/*.dom.test.ts", "packages/*/**/*.dom.test.tsx"];
const NARRATION_TESTS = [
  "packages/dev-scripts/test/estimate-rate.test.ts",
  "packages/dev-scripts/test/music-level.test.ts",
  "packages/dev-scripts/test/true-peak.test.ts",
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

/** An import of a file that a scene loads (`import logo from "./logo.svg"`) is its `Asset`, as in the
 * bundles of the videos (`assetModule`). */
function aulaFiles(): Plugin {
  return {
    name: "aula-files",
    enforce: "pre",
    load(id) {
      const file = id.split("?")[0] ?? id;
      return isAssetFile(file) ? assetModule(file) : null;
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
        ...CI_WORKERS,
        name: "node",
        include:
          only == null
            ? ["packages/*/**/*.test.ts", "projects/**/*.test.ts", "fixtures/**/*.test.ts"]
            : [`${only}/**/*.test.ts`],
        exclude: [...EXCLUDE, ...DOM_TESTS, ...NARRATION_TESTS],
      },
    },
    {
      extends: true,
      test: {
        ...CI_WORKERS,
        name: "dom",
        include: only == null ? [...DOM_TESTS] : [`${only}/**/*.dom.test.ts`, `${only}/**/*.dom.test.tsx`],
        environment: "happy-dom",
      },
    },
  ];
  const narration = NARRATION_TESTS.filter((file) => only == null || file.startsWith(`${only}/`));
  if (narration.length > 0) {
    projects.push({ extends: true, test: { ...CI_WORKERS, name: "narration", include: narration } });
  }
  return defineConfig({
    // The workspace root, also when Vitest runs in a package folder.
    root: import.meta.dirname,
    plugins: [rawText(), aulaFiles()],
    // The packages that a host provides to the bundle of a repository (`PROVIDED_IMPORTS` of
    // aula-project): the bundle and the test have one engine.
    resolve: {
      alias: {
        "aula-provide:@beff/aula": join(import.meta.dirname, "packages/aula/src/index.ts"),
        "aula-provide:@beff/aula-method": join(import.meta.dirname, "packages/aula-method/src/index.ts"),
      },
    },
    test: {
      exclude: EXCLUDE,
      tags: [
        { name: "program", description: "Starts aula as a program (packages/aula-cli/test/program.ts)." },
        { name: "rust", description: "Runs a binary of crates/ with cargo (packages/dev-scripts/test/draw-frames.ts)." },
      ],
      // A test or a hook that hangs fails with its name in the log. A slow test sets its own, larger
      // timeout.
      testTimeout: 5_000,
      hookTimeout: 10_000,
      teardownTimeout: 10_000,
      // Each worker keeps its modules from file to file (Vitest's "Improving Performance" guide):
      // the engine, the G2P data and MathJax load one time for each worker, not for each file
      // (`pageEngine()` of `aula-engine/test`).
      isolate: false,
      sequence: { sequencer: SlowestFirstSequencer },
      projects,
    },
  });
}

export default testsIn();
