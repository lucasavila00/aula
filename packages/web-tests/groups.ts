// The groups of the web tests: their spec files, their browsers and the workspace packages that
// they test. playwright.config.ts makes a project `<group>-<browser>` of each, and the job `changes`
// of CI (packages/dev-scripts/ci-jobs.ts) runs only the groups that a change can affect. It imports
// nothing: that job installs only dev-scripts.
import { readdirSync } from "node:fs";

export type Browser = "chromium" | "firefox" | "webkit";

export const BROWSER_NAMES: readonly Browser[] = ["chromium", "firefox", "webkit"];

// The spec files that run in more than Chromium: where the browser engine changes the result for
// aula. The player from click to sound with the audio interruptions (pages), its sound with no animation frames (hidden-tab), the embed clips
// (landing), Cache Storage (workers),
// the full load of a new version of the site (new-version), the real
// narrator in WebAssembly (offline), the stream of the final sound (sound-stream), the page of sounds from the disk (sounds), a text that a page speaks (voice), the audio element (sound-output), the part of a page that scrolls (video-page),
// the place that the link of a row covers (cloud-rows), the player in a frame of another site (card, embed), and
// in WebKit the pixels (golden) and the missing `Symbol.dispose` (no-dispose). Routes, layouts,
// menus, requests and bundles are the same React and engine code in each browser: a file that is
// not here runs only in the `*-chromium` projects. In a file that is here, a test with the tag `@chromium` also
// runs only there, and a test with the tag `@safari` (a fake of what Safari does) does not run in Firefox. A file that runs in WebKit uses the `test` of
// test.ts.
//
// A test of a page that runs in a frame of another site (the card, the embed page) runs in the three browsers: each one has
// its own rules for a frame, for its sandbox and for its CSP.
const BROWSERS_OF: Readonly<Record<string, readonly Browser[]>> = {
  "pages.spec.ts": ["chromium", "firefox", "webkit"],
  "hidden-tab.spec.ts": ["chromium", "firefox", "webkit"],
  "landing.spec.ts": ["chromium", "firefox", "webkit"],
  "workers.spec.ts": ["chromium", "firefox", "webkit"],
  "new-version.spec.ts": ["chromium", "firefox", "webkit"],
  "offline.spec.ts": ["chromium", "firefox", "webkit"],
  "sound-stream.spec.ts": ["chromium", "firefox", "webkit"],
  "sounds.spec.ts": ["chromium", "firefox", "webkit"],
  "voice.spec.ts": ["chromium", "firefox", "webkit"],
  "sound-output.spec.ts": ["chromium", "firefox", "webkit"],
  "golden.spec.ts": ["chromium", "webkit"],
  "clip.spec.ts": ["chromium", "firefox", "webkit"],
  "video-page.spec.ts": ["chromium", "firefox", "webkit"],
  "cloud-rows.spec.ts": ["chromium", "firefox", "webkit"],
  "card.spec.ts": ["chromium", "firefox", "webkit"],
  "embed.spec.ts": ["chromium", "firefox", "webkit"],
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
  /** The tests of one file run at the same time too. Else one worker runs a file from its start to its end. */
  fullyParallel?: true | null | undefined;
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
  { name: "one-vm", packages: [], workers: 1, testMatch: ["one-vm.spec.ts"] },
  {
    name: "cloud-app",
    packages: CLOUD,
    // cloud-app.spec.ts takes about 6 minutes in CI: with one worker for it, the other one has nothing to do at the end.
    fullyParallel: true,
    testMatch: ["cloud-app.spec.ts", "card.spec.ts", "embed.spec.ts", "cloud-rows.spec.ts", "video-page.spec.ts"],
  },
  {
    name: "player",
    packages: PLAYER,
    testMatch: [
      "landing.spec.ts",
      "first-screen.spec.ts",
      "first-play.spec.ts",
      "spanish.spec.ts",
      "settings-menu.spec.ts",
      "resolution.spec.ts",
      "responsive.spec.ts",
      "splash-layout.spec.ts",
      "end-screen.spec.ts",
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
      "hidden-tab.spec.ts",
    ],
  },
  {
    name: "site",
    packages: PLAYER,
    testMatch: [
      "site.spec.ts",
      "clip.spec.ts",
      "playback.spec.ts",
      "picture-textures.spec.ts",
      "seek-bar.spec.ts",
      "no-dispose.spec.ts",
      "speed.spec.ts",
      "view-moves.spec.ts",
      "downloads.spec.ts",
      "player-package.spec.ts",
      "library.spec.ts",
    ],
  },
  // A group of its own: only these tests read the site `golden`, which takes long to build.
  { name: "golden", packages: PLAYER, testMatch: ["golden.spec.ts"] },
  { name: "base", packages: PLAYER, testMatch: ["routes.spec.ts", "deep-links.spec.ts"] },
  {
    name: "offline",
    packages: PLAYER,
    testMatch: ["offline.spec.ts", "prebuilt.spec.ts", "sound-stream.spec.ts", "sounds.spec.ts"],
  },
  { name: "voice", packages: ["packages/aula-voice"], testMatch: ["voice.spec.ts", "sound-output.spec.ts"] },
];

/** The groups that a change of `file` (a path in packages/web-tests) runs: a spec file (and its
 * snapshots) runs its own groups, cloud-setup.ts runs the two groups that use it, and keycloak/ runs the group
 * `cloud`. Every other file runs all the groups. */
export function groupsOfFile(file: string): readonly string[] {
  if (file === "cloud-setup.ts") return ["cloud", "one-vm"];
  if (file.startsWith("keycloak/")) return ["cloud"];
  const spec = /^tests\/([^/]+\.spec\.ts)(?:-snapshots\/|$)/u.exec(file)?.[1];
  const own = GROUPS.filter((group) => spec != null && group.testMatch.includes(spec)).map((group) => group.name);
  return own.length > 0 ? own : GROUPS.map((group) => group.name);
}

/** The CI jobs of the web tests: 4 jobs of 10 minutes or less, each with the groups that it runs in each browser. Most of
 * the first job is `cloud-app`. Only the third job builds the sites of the group `offline`, and only the fourth one the site
 * `golden`, which takes the longest. The groups `cloud` and `one-vm` are in none: each has a job of CI that builds the images of the servers. */
export const WEB_SHARDS: readonly Readonly<Partial<Record<Browser, readonly string[]>>>[] = [
  { chromium: ["cloud-app", "base"], firefox: ["cloud-app"] },
  { chromium: ["pages", "site", "voice"], firefox: ["pages", "site", "voice"], webkit: ["pages"] },
  { chromium: ["player", "offline"], firefox: ["player", "offline"], webkit: ["player", "offline"] },
  { chromium: ["golden"], webkit: ["cloud-app", "site", "golden", "voice"] },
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

/** The names of the spec files. */
export const specFiles = (): string[] =>
  readdirSync(new URL("tests", import.meta.url)).filter((file) => file.endsWith(".spec.ts"));
