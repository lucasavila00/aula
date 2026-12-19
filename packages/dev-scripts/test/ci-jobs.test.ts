// The jobs of CI that a change runs (ci-jobs.ts), on the real graph of the workspace.
import { readdirSync } from "node:fs";

import { expect, test } from "vitest";

import { CHROMIUM_SHARDS, GROUPS, selectedGroups } from "../../web-tests/groups.ts";
import { ALL_JOBS, ciJobs, type CiJobs } from "../ci-jobs.ts";
import { edges, FOLDERS, testFolders } from "../workspace-graph.ts";

const EDGES = edges();
const WITH_TESTS = testFolders();
const NONE: CiJobs = { rust: false, lint: false, pack: false, roots: "", vitest: "", web: "", webJobs: [] };
const PLAYER_GROUPS = "node edit pages site base offline";
/** The player groups in the 3 browsers: all the web jobs but the aula-cloud tests. */
const PLAYER_JOBS = [
  {
    browser: "chromium",
    shard: 1,
    shards: 2,
    select: "--project=node-chromium --project=edit-chromium --workers=4",
  },
  {
    browser: "chromium",
    shard: 2,
    shards: 2,
    select:
      "--project=pages-chromium --project=site-chromium --project=base-chromium --project=offline-chromium --workers=4",
  },
  {
    browser: "firefox",
    shard: 1,
    shards: 1,
    select:
      "--project=node-firefox --project=pages-firefox --project=site-firefox --project=offline-firefox --workers=2",
  },
  {
    browser: "webkit",
    shard: 1,
    shards: 1,
    select: "--project=node-webkit --project=pages-webkit --project=site-webkit --project=offline-webkit --workers=1",
  },
] as const;
const CLOUD_GROUPS = "cloud cloud-upgrade";
/** The two cloud groups in Chromium: separate jobs, because they use the same ports. */
const CLOUD_JOBS = [
  { browser: "chromium", shard: 1, shards: 2, select: "--project=cloud-chromium --workers=1" },
  { browser: "chromium", shard: 2, shards: 2, select: "--project=cloud-upgrade-chromium --workers=1" },
] as const;
const CLOUD_JOB = [
  { browser: "chromium", shard: 1, shards: 1, select: "--project=cloud-chromium --workers=1" },
] as const;
const CLOUD_UPGRADE_JOB = [
  { browser: "chromium", shard: 1, shards: 1, select: "--project=cloud-upgrade-chromium --workers=1" },
] as const;
const WEB_TEST_JOBS = { ...NONE, lint: true, pack: true, vitest: "packages/dev-scripts/ packages/tts-tests/" } as const;

test.each<[string, string[], CiJobs]>([
  ["the docs only", ["docs/adr/x.md", "README.md"], NONE],
  ["a crate", ["crates/aula-engine/src/lib.rs"], ALL_JOBS],
  ["CI", [".github/workflows/ci.yml"], ALL_JOBS],
  [
    "a shell that no other package uses",
    ["packages/aula-homepage/build.ts"],
    { ...NONE, lint: true, pack: true, vitest: "packages/aula-homepage/" },
  ],
  [
    "a package of the fixtures",
    ["packages/aula-method/METHOD.md"],
    { ...ALL_JOBS, rust: false, web: PLAYER_GROUPS, webJobs: [...PLAYER_JOBS] },
  ],
  ["a real video", ["projects/es/index.ts"], { ...NONE, lint: true, roots: "projects/es" }],
  [
    "a web test",
    ["packages/web-tests/tests/pages.spec.ts"],
    {
      ...NONE,
      lint: true,
      pack: true,
      vitest: "packages/dev-scripts/ packages/tts-tests/",
      web: "pages",
      webJobs: [
        { browser: "chromium", shard: 1, shards: 1, select: "--project=pages-chromium --workers=4" },
        { browser: "firefox", shard: 1, shards: 1, select: "--project=pages-firefox --workers=2" },
        { browser: "webkit", shard: 1, shards: 1, select: "--project=pages-webkit --workers=1" },
      ],
    },
  ],
  [
    "aula-cloud",
    ["packages/aula-cloud/src/x.ts"],
    { ...NONE, lint: true, pack: true, vitest: "packages/aula-cloud/", web: CLOUD_GROUPS, webJobs: [...CLOUD_JOBS] },
  ],
  [
    "the Worker of aula-cloud",
    ["packages/aula-cloud-worker/src/x.ts"],
    {
      ...NONE,
      lint: true,
      pack: true,
      vitest: "packages/aula-cloud/ packages/aula-cloud-worker/",
      web: CLOUD_GROUPS,
      webJobs: [...CLOUD_JOBS],
    },
  ],
  [
    "the client of aula-cloud",
    ["packages/aula-cloud-client/src/x.ts"],
    {
      ...NONE,
      lint: true,
      pack: true,
      vitest: "packages/aula-cloud/ packages/aula-cloud-worker/ packages/aula-storybook/",
      web: CLOUD_GROUPS,
      webJobs: [...CLOUD_JOBS],
    },
  ],
  [
    "the core of aula-cloud",
    ["packages/aula-cloud-core/src/x.ts"],
    {
      ...NONE,
      lint: true,
      pack: true,
      vitest: "packages/aula-cloud/ packages/aula-cloud-worker/ packages/aula-storybook/",
      web: CLOUD_GROUPS,
      webJobs: [...CLOUD_JOBS],
    },
  ],
  [
    "a Storybook story",
    ["packages/aula-storybook/src/cloud/videos.stories.tsx"],
    { ...NONE, lint: true, pack: true, vitest: "packages/aula-storybook/" },
  ],
  [
    "a test of aula-cloud",
    ["packages/web-tests/tests/cloud.spec.ts"],
    { ...WEB_TEST_JOBS, web: "cloud", webJobs: [...CLOUD_JOB] },
  ],
  [
    "a test of the aula-cloud upgrade",
    ["packages/web-tests/tests/cloud-upgrade.spec.ts"],
    { ...WEB_TEST_JOBS, web: "cloud-upgrade", webJobs: [...CLOUD_UPGRADE_JOB] },
  ],
  [
    "the shared setup of the cloud tests",
    ["packages/web-tests/cloud-setup.ts"],
    { ...WEB_TEST_JOBS, web: CLOUD_GROUPS, webJobs: [...CLOUD_JOBS] },
  ],
  [
    "the Keycloak realms of the cloud tests",
    ["packages/web-tests/keycloak/aula-realm.json"],
    { ...WEB_TEST_JOBS, web: CLOUD_GROUPS, webJobs: [...CLOUD_JOBS] },
  ],
  [
    "the player",
    ["packages/aula-player/src/x.ts"],
    { ...ALL_JOBS, rust: false, web: PLAYER_GROUPS, webJobs: [...PLAYER_JOBS] },
  ],
  ["a path with no rule", ["new-folder/x.ts"], ALL_JOBS],
])("%s", (_, paths, jobs) => {
  expect(ciJobs(paths, FOLDERS, EDGES, WITH_TESTS)).toEqual(jobs);
});

test("on main, the web matrix has 4 Chromium shards, Firefox and WebKit", () => {
  expect(ALL_JOBS.webJobs.map((j) => `${j.browser} ${String(j.shard)}/${String(j.shards)}`)).toEqual([
    "chromium 1/4",
    "chromium 2/4",
    "chromium 3/4",
    "chromium 4/4",
    "firefox 1/1",
    "webkit 1/1",
  ]);
});

test("the cloud groups run one test at a time, in separate Chromium shards", () => {
  const cloud = GROUPS.filter((g) => g.name.startsWith("cloud"));
  expect(cloud.map((g) => g.workers)).toEqual([1, 1]);
  const shards = cloud.map((g) => CHROMIUM_SHARDS.findIndex((shard) => shard.includes(g.name)));
  expect(new Set(shards).size).toBe(cloud.length);
});

test("each spec file of web-tests is in one group, and each group in one Chromium shard", () => {
  const specs = readdirSync(new URL("../../web-tests/tests", import.meta.url)).filter((f) => f.endsWith(".spec.ts"));
  expect(GROUPS.flatMap((g) => g.testMatch).toSorted()).toEqual(specs.toSorted());
  expect(CHROMIUM_SHARDS.flat().toSorted()).toEqual(GROUPS.map((g) => g.name).toSorted());
});

test("selectedGroups reads the groups of --project, or null for all groups", () => {
  expect(selectedGroups([])).toBeNull();
  expect(selectedGroups(["--project=node-chromium", "--project=edit-chromium", "--workers=4"])).toEqual(
    new Set(["node", "edit"]),
  );
  expect(selectedGroups(["--project", "cloud-upgrade-chromium"])).toEqual(new Set(["cloud-upgrade"]));
  expect(selectedGroups(["--project=*-firefox"])).toBeNull();
  expect(selectedGroups(["--project=no-group-chromium"])).toBeNull();
});
