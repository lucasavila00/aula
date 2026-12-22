// The jobs of CI that a pull request runs, from the paths that it changes (.github/workflows/ci.yml,
// the job `changes`). A change runs the jobs of each workspace package that it changes and of each
// package that uses one of these, to any depth. A change of the engine, of CI or of a path with no
// rule runs all the jobs. A change of the docs only runs no job. Of the web tests, it runs only the
// groups (packages/web-tests/groups.ts) that the change can affect, in the browsers of each.
import path from "node:path";

import { COMPONENT_INPUTS } from "../aula-engine/scripts/components.ts";
import { BROWSER_NAMES, type Browser, CHROMIUM_SHARDS, GROUPS, groupsOfFile, runsIn } from "../web-tests/groups.ts";
import { type Edge, folderOf } from "./workspace-graph.ts";

/** The uses of a package that no import shows: `from` runs or bundles `to` by its path. */
const USES_BY_PATH: readonly Omit<Edge, "where">[] = [
  // `pnpm aula` in each root.
  { from: "fixtures", to: "packages/aula-cli" },
  { from: "projects/en", to: "packages/aula-cli" },
  { from: "projects/pt-br", to: "packages/aula-cli" },
  { from: "projects/es", to: "packages/aula-cli" },
  // The CLI bundles the page of the player.
  { from: "packages/aula-cli", to: "packages/aula-player" },
  // The build of aula-cloud runs the build of the Worker, which runs the build of its client.
  { from: "packages/aula-cloud", to: "packages/aula-cloud-worker" },
  { from: "packages/aula-cloud-worker", to: "packages/aula-cloud-client" },
  // The tests of the Worker apply the migration files of aula-cloud.
  { from: "packages/aula-cloud-worker", to: "packages/aula-cloud" },
];

const WEB_TESTS = "packages/web-tests";

/** One job of the web matrix of CI: the projects of the selected groups in one browser. */
type WebJob = { browser: Browser; shard: number; shards: number; select: string };

/** Whether `group` has a project in `browser`: one of its spec files runs there. */
function hasProject(group: string, browser: Browser): boolean {
  return GROUPS.some((g) => g.name === group && g.testMatch.some((file) => runsIn(file, browser)));
}

/** The Playwright options of one job: the projects of `names` in `browser`, and its workers. A
 * group with one worker runs one test at a time. Chromium and Firefox run 2 tests at a time:
 * most of a test's time waits on builds and playback, so the runner's cores are idle then.
 * WebKit runs 1 (a timing test flaked at two). */
function select(browser: Browser, names: readonly string[]): string {
  const one = names.some((name) => GROUPS.find((group) => group.name === name)?.workers === 1);
  const workers = browser === "webkit" || one ? 1 : 2;
  return [...names.map((n) => `--project=${n}-${browser}`), `--workers=${String(workers)}`].join(" ");
}

/** The jobs of the web matrix for the groups `groups`. Chromium runs its groups in the shards of
 * CHROMIUM_SHARDS, and Firefox and WebKit in 1 job each. A shard or a browser with no group has no
 * job. */
function webJobs(groups: readonly string[]): WebJob[] {
  return BROWSER_NAMES.flatMap((browser) => {
    const shards = (browser === "chromium" ? CHROMIUM_SHARDS : [GROUPS.map((g) => g.name)])
      .map((shard) => shard.filter((g) => groups.includes(g) && hasProject(g, browser)))
      .filter((shard) => shard.length > 0);
    return shards.map((names, i) => ({ browser, shard: i + 1, shards: shards.length, select: select(browser, names) }));
  });
}

/** The roots that `aula check` of the job `lint` checks. */
const ROOTS = ["projects/en", "projects/pt-br", "projects/es", "fixtures"] as const;

/** The paths that change only the docs: no step of CI reads them (oxfmt ignores Markdown). */
function isDocs(file: string): boolean {
  return file.startsWith("docs/") || file.startsWith(".changeset/") || (!file.includes("/") && file.endsWith(".md"));
}

/** The paths that run all the jobs: the engine, CI and the scripts of CI, and the root files. */
function isEverything(file: string, folder: string | null | undefined): boolean {
  return (
    COMPONENT_INPUTS.some((glob) => path.matchesGlob(file, glob)) ||
    file.startsWith(".github/") ||
    file.startsWith(".githooks/") ||
    folder === "packages/dev-scripts" ||
    !file.includes("/") ||
    folder == null
  );
}

/** The outputs of the job `changes`: the jobs and the steps that the other jobs run. */
export type CiJobs = {
  rust: boolean;
  lint: boolean;
  /** The bundle check, the Storybook build, the pack check and the stylesheet check of the job `lint`. */
  pack: boolean;
  /** The roots of `aula check`, separated by spaces. */
  roots: string;
  /** `all`, empty for no Vitest, or the folders of the Vitest filters, each with a `/` at the end. */
  vitest: string;
  /** The groups of the web tests, separated by spaces. */
  web: string;
  /** The jobs of the web matrix (`webJobs` of `web`). */
  webJobs: WebJob[];
};

const ALL_GROUPS = GROUPS.map((g) => g.name);

/** All the jobs: a run on main, or a change that can affect everything. */
export const ALL_JOBS: CiJobs = {
  rust: true,
  lint: true,
  pack: true,
  roots: ROOTS.join(" "),
  vitest: "all",
  web: ALL_GROUPS.join(" "),
  webJobs: webJobs(ALL_GROUPS),
};

/** The jobs that a change of `paths` runs. `folders` are the workspace package folders, `edges`
 * their uses (workspace-graph.ts) and `withTests` the folders that have a Vitest file. */
export function ciJobs(
  paths: readonly string[],
  folders: readonly string[],
  edges: readonly Omit<Edge, "where">[],
  withTests: readonly string[],
): CiJobs {
  const changed = new Set<string>();
  const groups = new Set<string>();
  for (const file of paths.filter((p) => !isDocs(p))) {
    const folder = folderOf(file, folders);
    if (isEverything(file, folder)) return ALL_JOBS;
    if (folder != null) changed.add(folder);
    if (folder === WEB_TESTS) for (const g of groupsOfFile(file.slice(WEB_TESTS.length + 1))) groups.add(g);
  }
  const users = new Map<string, string[]>();
  for (const { from, to } of [...edges, ...USES_BY_PATH]) users.set(to, [...(users.get(to) ?? []), from]);
  const affected = new Set(changed);
  for (const folder of affected) for (const user of users.get(folder) ?? []) affected.add(user);
  const has = affected.has.bind(affected);
  const allVitest = has("fixtures") || has("examples/example-kit");
  for (const { name, packages } of GROUPS) if (packages.some(has)) groups.add(name);
  const web = ALL_GROUPS.filter((g) => groups.has(g));
  return {
    rust: false,
    lint: affected.size > 0,
    pack: [...affected].some((f) => f.startsWith("packages/")),
    roots: ROOTS.filter(has).join(" "),
    vitest: allVitest
      ? "all"
      : withTests
          .filter(has)
          .toSorted()
          .map((f) => `${f}/`)
          .join(" "),
    web: web.join(" "),
    webJobs: webJobs(web),
  };
}
