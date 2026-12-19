// The jobs of CI that a pull request runs, from the paths that it changes (.github/workflows/ci.yml,
// the job `changes`). A change runs the jobs of each workspace package that it changes and of each
// package that uses one of these, to any depth. A change of the engine, of CI or of a path with no
// rule runs all the jobs. A change of the docs only runs no job.
import path from "node:path";

import { COMPONENT_INPUTS } from "../aula-engine/scripts/components.ts";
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
  // The sites of the web tests are the fixtures.
  { from: "packages/web-tests", to: "fixtures" },
  // aula-cloud ships the build of its Worker.
  { from: "packages/aula-cloud", to: "packages/aula-cloud-worker" },
];

/** The files of web-tests that only the aula-cloud tests use: cloud.spec.ts and
 * cloud-upgrade.spec.ts pack aula-cloud, with cloud-setup.ts and the Keycloak of keycloak/. */
function isCloudTest(file: string): boolean {
  return /^packages\/web-tests\/(tests\/cloud[^/]*\.spec\.ts|cloud-setup\.ts|keycloak\/)/u.test(file);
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
  /** The bundle check, the Storybook build and the pack check of the job `lint`. */
  pack: boolean;
  /** The roots of `aula check`, separated by spaces. */
  roots: string;
  /** `all`, empty for no Vitest, or the folders of the Vitest filters, each with a `/` at the end. */
  vitest: string;
  web: boolean;
  /** The aula-cloud tests in the first Chromium shard of the web tests. */
  cloud: boolean;
};

/** All the jobs: a run on main, or a change that can affect everything. */
export const ALL_JOBS: CiJobs = {
  rust: true,
  lint: true,
  pack: true,
  roots: ROOTS.join(" "),
  vitest: "all",
  web: true,
  cloud: true,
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
  for (const file of paths.filter((p) => !isDocs(p))) {
    const folder = folderOf(file, folders);
    if (isEverything(file, folder)) return ALL_JOBS;
    if (folder != null) changed.add(folder);
  }
  const users = new Map<string, string[]>();
  for (const { from, to } of [...edges, ...USES_BY_PATH]) users.set(to, [...(users.get(to) ?? []), from]);
  const affected = new Set(changed);
  for (const folder of affected) for (const user of users.get(folder) ?? []) affected.add(user);
  const has = affected.has.bind(affected);
  const allVitest = has("fixtures") || has("examples/example-kit");
  const cloud = has("packages/aula-cloud") || paths.some(isCloudTest);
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
    web: has("packages/web-tests") || cloud,
    cloud,
  };
}
