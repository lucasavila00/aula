// The groups of the web tests: their spec files, their browsers and the workspace packages that
// they test. playwright.config.ts makes a project `<group>-<browser>` of each, and the job `changes`
// of CI (packages/dev-scripts/ci-jobs.ts) runs only the groups that a change can affect. It uses no
// npm package: CI runs ci-jobs.ts with no `pnpm install`.

export type Browser = "chromium" | "firefox" | "webkit";

export const BROWSER_NAMES: readonly Browser[] = ["chromium", "firefox", "webkit"];

// The spec files that run in more than Chromium: where the browser engine changes the result for
// aula. The player from click to sound with the audio interruptions (pages), the embed clips
// (landing), the pool worker and Cache Storage (workers),
// the full load of a new version of the site (new-version), the real
// narrator in WebAssembly (offline), the audio processor at each sample rate (audio-render), and
// in WebKit the pixels (golden) and the missing `Symbol.dispose` (no-dispose). Routes, layouts,
// menus, requests and bundles are the same React and engine code in each browser: a file that is
// not here runs only in the `*-chromium` projects. A file that runs in WebKit uses the `test` of
// test.ts.
const BROWSERS_OF: Readonly<Record<string, readonly Browser[]>> = {
  "pages.spec.ts": ["chromium", "firefox", "webkit"],
  "landing.spec.ts": ["chromium", "firefox", "webkit"],
  "workers.spec.ts": ["chromium", "firefox", "webkit"],
  "new-version.spec.ts": ["chromium", "firefox", "webkit"],
  "offline.spec.ts": ["chromium", "firefox", "webkit"],
  "audio-render.spec.ts": ["chromium", "firefox", "webkit"],
  "golden.spec.ts": ["chromium", "webkit"],
  "no-dispose.spec.ts": ["webkit"],
};

/** Whether the spec file `file` runs in `browser`. */
export const runsIn = (file: string, browser: Browser): boolean =>
  (BROWSERS_OF[file] ?? ["chromium"]).includes(browser);

/** The packages of the player groups: they serve the fixtures with `aula build` of the CLI, which
 * bundles the player. */
const PLAYER = ["packages/aula-cli", "fixtures"];

/** The packages of the cloud groups: aula-cloud ships the Worker, which copies the client, and the
 * client and the Worker use the core. */
const CLOUD = [
  "packages/aula-cloud",
  "packages/aula-cloud-worker",
  "packages/aula-cloud-client",
  "packages/aula-cloud-core",
];

export type Group = {
  name: string;
  /** The workspace package folders that the group tests. A change of one of them, or of a package
   * that they use (to any depth), runs the group. */
  packages: readonly string[];
  workers?: number | null | undefined;
  testMatch: readonly string[];
};

// The groups in the order of playwright.config.ts (it says what each one tests). The cloud group is
// the slowest: it runs first.
export const GROUPS: readonly Group[] = [
  { name: "cloud", packages: CLOUD, workers: 1, testMatch: ["cloud.spec.ts", "cloud-app.spec.ts"] },
  // The same spec on the Docker image of the server in Rust, which has the web app. A crate runs all the groups.
  {
    name: "cloud-server",
    packages: ["packages/aula-cloud-client", "packages/aula-cloud-core"],
    workers: 1,
    testMatch: ["cloud.spec.ts", "cloud-sign-in.spec.ts", "cloud-git.spec.ts"],
  },
  {
    name: "player",
    packages: PLAYER,
    testMatch: [
      "landing.spec.ts",
      "first-play.spec.ts",
      "notice.spec.ts",
      "pool.spec.ts",
      "voices.spec.ts",
      "settings-menu.spec.ts",
      "responsive.spec.ts",
      "splash-layout.spec.ts",
    ],
  },
  {
    name: "pages",
    packages: PLAYER,
    testMatch: [
      "pages.spec.ts",
      "workers.spec.ts",
      "new-version.spec.ts",
      "render-budget.spec.ts",
      "clock.spec.ts",
      "player-look.spec.ts",
      "on-demand.spec.ts",
    ],
  },
  {
    name: "site",
    packages: PLAYER,
    testMatch: [
      "site.spec.ts",
      "playback.spec.ts",
      "golden.spec.ts",
      "isolation.spec.ts",
      "picture-textures.spec.ts",
      "voices-site.spec.ts",
      "seek-bar.spec.ts",
      "no-dispose.spec.ts",
      "audio-render.spec.ts",
      "speed.spec.ts",
      "view-moves.spec.ts",
      "downloads.spec.ts",
      "bundles.spec.ts",
      "player-package.spec.ts",
      "library.spec.ts",
    ],
  },
  { name: "base", packages: PLAYER, testMatch: ["routes.spec.ts", "deep-links.spec.ts"] },
  { name: "offline", packages: PLAYER, testMatch: ["offline.spec.ts"] },
];

/** The groups that a change of `file` (a path in packages/web-tests) runs: a spec file (and its
 * snapshots) runs its own groups, and cloud-setup.ts and keycloak/ run the two cloud groups, the only
 * groups that use them. Every other file runs all the groups. */
export function groupsOfFile(file: string): readonly string[] {
  if (/^(cloud-setup\.ts|keycloak\/)/u.test(file)) return ["cloud", "cloud-server"];
  const spec = /^tests\/([^/]+\.spec\.ts)(?:-snapshots\/|$)/u.exec(file)?.[1];
  const own = GROUPS.filter((group) => spec != null && group.testMatch.includes(spec)).map((group) => group.name);
  return own.length > 0 ? own : GROUPS.map((group) => group.name);
}

/** The CI jobs of the web tests in Chromium: 3 shards of these groups. The `cloud` group runs in a
 * shard of its own: its Container starts change the machine's network, and Chromium fails requests
 * in flight with `ERR_NETWORK_CHANGED` (cloud.spec.ts), so the other groups cannot run next to it.
 * The other groups are in the shards so that the two take about the same time. The group
 * `cloud-server` is in none: the job `cloud-server` of CI builds its image and runs it. */
export const CHROMIUM_SHARDS: readonly (readonly string[])[] = [
  ["cloud"],
  ["player", "pages"],
  ["site", "base", "offline"],
];

/** The groups of the `--project=<group>-<browser>` options in `args`, or null for all groups
 * (no project option, or one that names no known group or has a pattern). The scripts of CI use
 * it to build only the sites and start only the servers that the selected projects read. */
export function selectedGroups(args: readonly string[]): Set<string> | null | undefined {
  const projects: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] ?? "";
    if (arg.startsWith("--project=")) projects.push(arg.slice("--project=".length));
    else if (arg === "--project") {
      const next = args[i + 1];
      if (next != null) projects.push(next);
      i++;
    }
  }
  if (projects.length === 0) return null;
  const groups = new Set<string>();
  for (const project of projects) {
    const group = /^(.*)-(?:chromium|firefox|webkit)$/.exec(project)?.[1];
    if (group == null || !GROUPS.some((one) => one.name === group)) return null;
    groups.add(group);
  }
  return groups;
}
