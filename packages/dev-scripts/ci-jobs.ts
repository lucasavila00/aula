// The jobs of CI that a pull request runs, from the paths that it changes (.github/workflows/ci.yml,
// the job `changes`). A change runs the jobs of each workspace package that it changes and of each
// package that uses one of these, to any depth. A change of the engine, of CI or of a path with no
// rule runs all the jobs. A change of the docs only runs no job. Of the web tests, it runs only the
// groups (packages/web-tests/groups.ts) that the change can affect, in the browsers of each.
import path from "node:path";

import { COMPONENT_INPUTS } from "../aula-engine/scripts/components.ts";
import { BROWSER_NAMES, CLOUD_JOB, GROUPS, groupsOfFile, WEB_SHARDS } from "../web-tests/groups.ts";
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
];

const WEB_TESTS = "packages/web-tests";

/** One job of the web matrix of CI: its browsers, separated by spaces, and the Playwright options of its projects. */
type WebJob = { browsers: string; shard: number; shards: number; select: string };

/** The Playwright options of the job `cloud` for the groups `groups`, or "" when the job does not run. */
function cloudJob(groups: readonly string[]): string {
  if (!groups.includes("cloud")) return "";
  const projects = CLOUD_JOB.filter((g) => groups.includes(g)).map((group) => `--project=${group}-chromium`);
  return [...projects, "--workers=2"].join(" ");
}

/** The jobs of the web matrix for the groups `groups` without those of the job `cloud`: the shards of WEB_SHARDS with only these groups. A shard
 * with no group has no job. Each job runs 2 tests at a time: most of a test's time waits on builds and playback,
 * so the runner's cores are idle then. */
function webJobs(groups: readonly string[]): WebJob[] {
  const elsewhere = groups.includes("cloud") ? CLOUD_JOB : [];
  const jobs = WEB_SHARDS.flatMap((shard) => {
    const projects = BROWSER_NAMES.flatMap((browser) =>
      (shard[browser] ?? [])
        .filter((g) => groups.includes(g) && !elsewhere.includes(g))
        .map((group) => ({ browser, group })),
    );
    if (projects.length === 0) return [];
    const browsers = BROWSER_NAMES.filter((browser) => projects.some((one) => one.browser === browser)).join(" ");
    const select = projects.map(({ browser, group }) => `--project=${group}-${browser}`);
    return [{ browsers, select: [...select, "--workers=2"].join(" ") }];
  });
  return jobs.map((job, i) => ({ ...job, shard: i + 1, shards: jobs.length }));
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
  /** The Playwright options of the job `cloud` (`cloudJob` of `web`), or "". */
  cloud: string;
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
  cloud: cloudJob(ALL_GROUPS),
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
  const allVitest = has("fixtures") || has("examples");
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
    cloud: cloudJob(web),
  };
}
