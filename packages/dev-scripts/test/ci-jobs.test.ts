// The jobs of CI that a change runs (ci-jobs.ts), on the real graph of the workspace.

import { expect, test } from "vitest";

import { BROWSER_NAMES, GROUPS, runsIn, selectedGroups, specFiles, WEB_SHARDS } from "web-tests/groups";
import { ALL_JOBS, ciJobs, type CiJobs } from "../ci-jobs.ts";
import { edges, FOLDERS, testFolders } from "../workspace-graph.ts";

const EDGES = edges();
const WITH_TESTS = testFolders();
const NONE: CiJobs = { rust: false, lint: false, pack: false, roots: "", vitest: "", web: "", webJobs: [] };
const PLAYER_GROUPS = "player pages site golden base offline";
/** The web jobs of a change of only the aula-cloud tests or their app. */
const CLOUD_APP_JOBS = [
  {
    browsers: "chromium firefox",
    shard: 1,
    shards: 2,
    select: "--project=cloud-app-chromium --project=cloud-app-firefox --workers=2",
  },
  { browsers: "webkit", shard: 2, shards: 2, select: "--project=cloud-app-webkit --workers=2" },
] as const;
/** The player groups in the 3 browsers. */
const PLAYER_JOBS = [
  {
    browsers: "chromium firefox",
    shard: 1,
    shards: 3,
    select: "--project=player-chromium --project=base-chromium --project=player-firefox --workers=2",
  },
  {
    browsers: "chromium firefox webkit",
    shard: 2,
    shards: 3,
    select:
      "--project=pages-chromium --project=site-chromium --project=pages-firefox --project=site-firefox --project=pages-webkit --workers=2",
  },
  {
    browsers: "chromium firefox webkit",
    shard: 3,
    shards: 3,
    select:
      "--project=golden-chromium --project=offline-chromium --project=offline-firefox --project=player-webkit --project=site-webkit --project=golden-webkit --project=offline-webkit --workers=2",
  },
] as const;
const WEB_TEST_JOBS = { ...NONE, lint: true, pack: true, vitest: "packages/dev-scripts/" } as const;

test.each<[string, string[], CiJobs]>([
  ["the docs only", ["docs/adr/x.md", "README.md"], NONE],
  ["a crate", ["crates/aula-engine/src/lib.rs"], ALL_JOBS],
  ["CI", [".github/workflows/ci.yml"], ALL_JOBS],
  [
    "a shell that no other package uses",
    ["packages/aula-homepage/build.ts"],
    {
      ...NONE,
      lint: true,
      pack: true,
      vitest: "packages/aula-homepage/",
      web: "voice",
      webJobs: [
        {
          browsers: "chromium firefox webkit",
          shard: 1,
          shards: 1,
          select: "--project=voice-chromium --project=voice-firefox --project=voice-webkit --workers=2",
        },
      ],
    },
  ],
  [
    "a package of the fixtures",
    ["packages/aula-method/METHOD.md"],
    { ...ALL_JOBS, rust: false, web: PLAYER_GROUPS, webJobs: [...PLAYER_JOBS] },
  ],
  ["a real video", ["projects/es/aula.json"], { ...NONE, lint: true, roots: "projects/es" }],
  [
    "a web test",
    ["packages/web-tests/tests/pages.spec.ts"],
    {
      ...NONE,
      lint: true,
      pack: true,
      vitest: "packages/dev-scripts/",
      web: "pages",
      webJobs: [
        {
          browsers: "chromium firefox webkit",
          shard: 1,
          shards: 1,
          select: "--project=pages-chromium --project=pages-firefox --project=pages-webkit --workers=2",
        },
      ],
    },
  ],
  [
    "the client of aula-cloud",
    ["packages/aula-cloud-client/src/x.ts"],
    {
      ...NONE,
      lint: true,
      pack: true,
      vitest: "packages/aula-cloud-client/ packages/aula-storybook/ packages/dev-scripts/",
      web: "cloud cloud-app",
      webJobs: [...CLOUD_APP_JOBS],
    },
  ],
  [
    "a Storybook story",
    ["packages/aula-storybook/src/cloud/videos.stories.tsx"],
    { ...NONE, lint: true, pack: true, vitest: "packages/aula-storybook/ packages/dev-scripts/" },
  ],
  [
    "the data of the stories",
    ["packages/aula-storybook/src/cloud/plain.ts"],
    {
      ...NONE,
      lint: true,
      pack: true,
      vitest: "packages/aula-storybook/ packages/dev-scripts/",
      web: "cloud-app",
      webJobs: [...CLOUD_APP_JOBS],
    },
  ],
  ["a test of aula-cloud", ["packages/web-tests/tests/cloud.spec.ts"], { ...WEB_TEST_JOBS, web: "cloud" }],
  [
    "the shared setup of the cloud tests",
    ["packages/web-tests/cloud-setup.ts"],
    { ...WEB_TEST_JOBS, web: "cloud one-vm" },
  ],
  [
    "the Keycloak realms of the cloud tests",
    ["packages/web-tests/keycloak/aula-realm.json"],
    { ...WEB_TEST_JOBS, web: "cloud" },
  ],
  ["the install on one VM", ["deploy/one-vm/compose.yaml"], ALL_JOBS],
  [
    "the player",
    ["packages/aula-player/src/x.ts"],
    { ...ALL_JOBS, rust: false, web: PLAYER_GROUPS, webJobs: [...PLAYER_JOBS] },
  ],
  ["a path with no rule", ["new-folder/x.ts"], ALL_JOBS],
])("%s", (_, paths, jobs) => {
  expect(ciJobs(paths, FOLDERS, EDGES, WITH_TESTS)).toEqual(jobs);
});

test("the cloud group runs one test at a time", () => {
  expect(GROUPS.find((g) => g.name === "cloud")?.workers).toBe(1);
});

test("each spec file of web-tests is in a group, and each project of a group in one web job", () => {
  const specs = specFiles();
  expect(GROUPS.flatMap((g) => g.testMatch).toSorted()).toEqual(specs.toSorted());
  const projects = BROWSER_NAMES.flatMap((browser) =>
    GROUPS.filter((g) => g.testMatch.some((file) => runsIn(file, browser))).map((g) => `${g.name}-${browser}`),
  );
  const sharded = WEB_SHARDS.flatMap((shard) =>
    BROWSER_NAMES.flatMap((browser) => (shard[browser] ?? []).map((group) => `${group}-${browser}`)),
  );
  // The groups `cloud` and `one-vm` run in the jobs that build the images of the servers.
  expect([...sharded, "cloud-chromium", "one-vm-chromium"].toSorted()).toEqual(projects.toSorted());
});

test("selectedGroups reads the groups of --project, or null for all groups", () => {
  expect(selectedGroups([])).toBeNull();
  expect(selectedGroups(["--project=player-chromium", "--project=pages-chromium", "--workers=2"])).toEqual(
    new Set(["player", "pages"]),
  );
  expect(selectedGroups(["--project", "cloud-chromium"])).toEqual(new Set(["cloud"]));
  expect(selectedGroups(["--project=*-firefox"])).toBeNull();
  expect(selectedGroups(["--project=no-group-chromium"])).toBeNull();
});
