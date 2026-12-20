// The groups of the web tests: their spec files, their browsers and the workspace packages that
// they test. playwright.config.ts makes a project `<group>-<browser>` of each, and the job `changes`
// of CI (packages/dev-scripts/ci-jobs.ts) runs only the groups that a change can affect. It uses no
// npm package: CI runs ci-jobs.ts with no `pnpm install`.

export type Browser = "chromium" | "firefox" | "webkit";

export const BROWSER_NAMES: readonly Browser[] = ["chromium", "firefox", "webkit"];

// The spec files that run in more than Chromium: where the browser engine changes the result for
// aula. The player from click to sound with the audio interruptions (pages), cross-origin
// isolation and the embed clips (shared), the pool worker and Cache Storage (workers), the real
// narrator in WebAssembly (offline), the audio processor at each sample rate (audio-render), and
// in WebKit the pixels (golden) and the missing `Symbol.dispose` (no-dispose). Routes, layouts,
// menus, requests and bundles are the same React and engine code in each browser: a file that is
// not here runs only in the `*-chromium` projects.
const BROWSERS_OF: Readonly<Record<string, readonly Browser[]>> = {
  "pages.spec.ts": ["chromium", "firefox", "webkit"],
  "shared.spec.ts": ["chromium", "firefox", "webkit"],
  "workers.spec.ts": ["chromium", "firefox", "webkit"],
  "offline.spec.ts": ["chromium", "firefox", "webkit"],
  "audio-render.spec.ts": ["chromium", "firefox", "webkit"],
  "golden.spec.ts": ["chromium", "webkit"],
  "no-dispose.spec.ts": ["webkit"],
};

/** Whether the spec file `file` runs in `browser`. */
export const runsIn = (file: string, browser: Browser): boolean =>
  (BROWSERS_OF[file] ?? ["chromium"]).includes(browser);

/** The packages of the player groups: they serve the fixtures with `aula web` or `aula site` of the
 * CLI, which bundles the player. */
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
  /** The group whose project of the same browser runs first. */
  after?: string | null | undefined;
  workers?: number | null | undefined;
  testMatch: readonly string[];
};

// The groups in the order of playwright.config.ts (it says what each one tests). The cloud groups
// are the slowest: they run first.
export const GROUPS: readonly Group[] = [
  { name: "cloud", packages: CLOUD, workers: 1, testMatch: ["cloud.spec.ts"] },
  { name: "cloud-app", packages: CLOUD, workers: 1, testMatch: ["cloud-app.spec.ts"] },
  { name: "cloud-drafts", packages: CLOUD, workers: 1, testMatch: ["cloud-drafts.spec.ts"] },
  {
    name: "node",
    packages: PLAYER,
    testMatch: [
      "shared.spec.ts",
      "node.spec.ts",
      "notice.spec.ts",
      "pool.spec.ts",
      "voices.spec.ts",
      "settings-menu.spec.ts",
      "responsive.spec.ts",
      "splash-layout.spec.ts",
    ],
  },
  { name: "edit", packages: PLAYER, after: "node", testMatch: ["edit.spec.ts"] },
  {
    name: "pages",
    packages: PLAYER,
    testMatch: [
      "pages.spec.ts",
      "workers.spec.ts",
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

/** The cloud groups: the three tests of aula-cloud (cloud-flow.ts). */
export const CLOUD_GROUPS: readonly string[] = ["cloud", "cloud-app", "cloud-drafts"];

/** The groups that a change of `file` (a path in packages/web-tests) runs: a spec file (and its
 * snapshots) runs its own group, and cloud-setup.ts, cloud-flow.ts and keycloak/ run the cloud
 * groups, the only groups that use them. Every other file runs all the groups. */
export function groupsOfFile(file: string): readonly string[] {
  if (/^(cloud-setup\.ts|cloud-flow\.ts|keycloak\/)/u.test(file)) return CLOUD_GROUPS;
  const spec = /^tests\/([^/]+\.spec\.ts)(?:-snapshots\/|$)/u.exec(file)?.[1];
  const own = GROUPS.filter((group) => spec != null && group.testMatch.includes(spec)).map((group) => group.name);
  return own.length > 0 ? own : GROUPS.map((group) => group.name);
}

/** The CI jobs of the web tests in Chromium: 5 shards of these groups. Each cloud group runs in a
 * shard of its own: its Container starts change the machine's network, and Chromium fails requests
 * in flight with `ERR_NETWORK_CHANGED` (cloud.spec.ts), so the player groups cannot run next to
 * it; and the cloud groups use the same ports, so two of them in one shard would run one after the
 * other. Each cloud test takes about 4 minutes in CI: two would take a job over 7 minutes. The
 * `node` group and `edit`, which depends on it, share a shard: in another shard, `node` would run
 * again as that dependency. `pages` is in their shard so that the two player shards take about the
 * same time. */
export const CHROMIUM_SHARDS: readonly (readonly string[])[] = [
  ["cloud"],
  ["cloud-app"],
  ["cloud-drafts"],
  ["node", "edit", "pages"],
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
