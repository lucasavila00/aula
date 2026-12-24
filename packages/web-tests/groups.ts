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
// not here runs only in the `*-chromium` projects. In a file that is here, a test with the tag `@chromium` also
// runs only there, and a test with the tag `@safari` (a fake of what Safari does) does not run in Firefox. A file that runs in WebKit uses the `test` of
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

/** The packages of the cloud groups: the web app of the server. A crate runs all the groups. */
const CLOUD = ["packages/aula-cloud-client"];

export type Group = {
  name: string;
  /** The workspace package folders that the group tests. A change of one of them, or of a package
   * that they use (to any depth), runs the group. */
  packages: readonly string[];
  /** The number of tests of the group that run at the same time, when it has a limit. */
  workers?: number | null | undefined;
  testMatch: readonly string[];
};

// The groups in the order of playwright.config.ts (it says what each one tests).
export const GROUPS: readonly Group[] = [
  {
    name: "cloud",
    packages: CLOUD,
    workers: 1,
    testMatch: ["cloud.spec.ts", "cloud-sign-in.spec.ts", "cloud-conformance.spec.ts"],
  },
  { name: "cloud-app", packages: CLOUD, testMatch: ["cloud-app.spec.ts"] },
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
 * snapshots) runs its own groups, and cloud-setup.ts and keycloak/ run the group `cloud`, the only
 * group that uses them. Every other file runs all the groups. */
export function groupsOfFile(file: string): readonly string[] {
  if (/^(cloud-setup\.ts|keycloak\/)/u.test(file)) return ["cloud"];
  const spec = /^tests\/([^/]+\.spec\.ts)(?:-snapshots\/|$)/u.exec(file)?.[1];
  const own = GROUPS.filter((group) => spec != null && group.testMatch.includes(spec)).map((group) => group.name);
  return own.length > 0 ? own : GROUPS.map((group) => group.name);
}

/** The groups that run in the job `cloud` of CI, which builds the image of the server for the group `cloud`. That
 * group runs one test at a time and leaves cores idle, so the others, which need no image, run next to it. When the
 * group `cloud` does not run, there is no job `cloud`, and the others run in a job of WEB_SHARDS. */
export const CLOUD_JOB: readonly string[] = ["cloud", "cloud-app", "base"];

/** The other CI jobs of the web tests: 2 jobs of about the same time, each with the groups that it runs in each
 * browser. */
export const WEB_SHARDS: readonly Readonly<Partial<Record<Browser, readonly string[]>>>[] = [
  { chromium: ["player", "pages"], firefox: ["player", "pages", "site", "offline"] },
  { chromium: ["site", "base", "offline", "cloud-app"], webkit: ["player", "pages", "site", "offline"] },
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
