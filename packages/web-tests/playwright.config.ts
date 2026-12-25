import { fileURLToPath } from "node:url";

import { defineConfig, devices } from "@playwright/test";

import { type Browser, GROUPS, runsIn, selectedGroups } from "./groups.ts";
import {
  BASE_PATH,
  BASE_SITE,
  FIXTURES_SITE,
  ISOLATION_SITE,
  OFFLINE_SITE,
  PAGES_SITE,
  SPANISH_PORT,
  SPANISH_SITE,
} from "./sites.ts";

const pages = 8766;
const site = 8767;
const base = 8768;
const offline = 8769;
const isolation = new URL(ISOLATION_SITE).port;
/** The Vite config of the preview servers of the built sites: it sends the isolation headers
 * (vite-preview.config.ts). The isolation server below has none. */
const previewConfig = fileURLToPath(new URL("vite-preview.config.ts", import.meta.url));

// The web app in Chromium, Firefox and WebKit (the engine of Safari), on sites that `aula build` made.
// - "player": the site of the fixtures, the same as "site". landing.spec.ts: the landing page and the
//   media files in a page; first-play.spec.ts: a page that narrates with the real aula-voice worker;
//   voices.spec.ts and settings-menu.spec.ts; pool.spec.ts; responsive.spec.ts: the layout of the
//   page on a phone, a tablet and a desktop. notice.spec.ts plays the site of the Spanish fixture.
// - "pages": the site of fixtures/pages/. Its tests put a fake narrator in
//   place of the narrator worker (aula-voice), so CI downloads no model.
// - "site": the site of the fixtures, made by `aula build` in fixtures.
//   playback.spec.ts plays one example on it through each path of the player, with a fake
//   narrator that the test controls; isolation.spec.ts (on its own server, with no isolation
//   headers) the service worker of a static host and the error screen of a page that is not
//   isolated, and voices-site.spec.ts the same error. seek-bar.spec.ts checks the ready parts of the seek bar;
//   no-dispose.spec.ts builds a video with no `Symbol.dispose`, as in Safari (#1047); speed.spec.ts
//   plays a video at 2× (#1151); downloads.spec.ts serves the site from a server of its own that
//   breaks the answer for the weight file (#1530); bundles.spec.ts serves the bundle of a video from
//   another folder, or with a manifest that the player refuses; player-package.spec.ts plays two
//   bundles from the built page under another path, as a host of players serves it;
//   library.spec.ts the page of a playlist and the link "All videos" (#1642).
// - "cloud": aula-cloud, one test at a time (it uses the ports of the servers and of Keycloak) in one worker,
//   which starts Keycloak in Docker one time (cloud-setup.ts). cloud.spec.ts runs the Docker images of the
//   servers (`pnpm build:cloud-images`) with the speech server phonon-native-en, pushes a repository in git,
//   which the server builds, plays the links and publishes it. cloud-sign-in.spec.ts: the sign-in of the
//   server. cloud-conformance.spec.ts: the official MCP tests against the server.
//   cloud-lock.spec.ts: two git + build servers on one folder.
// - "cloud-app": the web app and the card of aula-cloud with a server of the test (cloud-app.spec.ts). It needs no
//   image and no Keycloak, so it is not in the group "cloud".
// - "base": the site of fixtures/playlist, served under a base path (`--base`). routes.spec.ts
//   opens the URL of each video, and moves back and forward between the list and the videos;
//   deep-links.spec.ts opens the links to a chapter and a time.
// - "offline": the site of a project with music, made with `aula build --copy-cdn`.
//   offline.spec.ts plays it with the real narrator and the hosts of aula blocked (#958).
//   prebuilt.spec.ts plays the site of the same project with its speech in it (`--prebuilt`).
//
// build-sites.ts builds the sites that the selected groups read, all at the same time, before
// Playwright starts (the `test` script, and a step of CI). Here `vite preview` only serves them,
// and only the servers of the selected groups start: a site that is not built stops its server
// with an error.
// The sites are served by `vite preview` with `appType: "mpa"` (aula-player's vite.ts): as a static
// host, it answers a path that is not a file of the site with 404, not with a page.
//
// A project is `<group>-<browser>`, for example `pages-firefox`. `--project '*-firefox'` runs all
// the tests in one browser. groups.ts lists the spec files of each group, the browsers of each
// file, and the packages that each group tests: CI runs only the groups that a change affects.
// Chromium's headless shell, like Safari, refuses unmuted play() without a user gesture, so the
// autoplay test means something there too.
// A run starts its projects in this order. WebKit is first: a group runs one test at a time there (a timing test
// flaked at two), so its long groups run next to the others and not alone at the end.
const BROWSERS: readonly [Browser, (typeof devices)[string]][] = [
  ["webkit", devices["Desktop Safari"]],
  ["firefox", devices["Desktop Firefox"]],
  ["chromium", devices["Desktop Chrome"]],
];

/** The server of each group (groups.ts has its files, its browsers and the packages it tests). */
const SERVERS: Readonly<Record<string, { port: number | string; path?: string | null | undefined }>> = {
  cloud: { port: site },
  "cloud-app": { port: pages },
  player: { port: site },
  pages: { port: pages },
  site: { port: site },
  base: { port: base, path: BASE_PATH },
  offline: { port: offline },
};

/** The groups that the run selects: only the servers that their projects read start. */
const SELECTED = selectedGroups([
  ...process.argv.slice(2),
  ...(process.env.SELECT?.split(/\s+/).filter(Boolean) ?? []),
]);
const usesServerOf = (...groups: readonly string[]): boolean =>
  SELECTED == null || groups.some((group) => SELECTED.has(group));

export default defineConfig({
  testDir: "tests",
  // A stuck test fails after 1 minute. The slowest test with no limit of its own takes about 40 s
  // in CI; a test that needs more (a build from scratch, a long playback) sets its own limit.
  timeout: 60_000,
  // In CI, the job of one shard, setup included, fails after 10 minutes (#966). A
  // run that hangs stops here first, with the names of its tests. A local run of every browser
  // takes longer: no limit there.
  globalTimeout: process.env.CI ? 8.5 * 60_000 : 0,
  workers: 1,
  // Each step with its time: the log of CI shows where a slow test spends it.
  reporter: [["list", { printSteps: true }]],
  // A service worker (the cross-origin isolation of #933) hides the page's requests from
  // `page.route`, and loads the page again one time. Only isolation.spec.ts allows it. The
  // preview servers send the isolation headers (vite-preview.config.ts), so their pages are
  // isolated with the service workers blocked.
  use: { trace: "retain-on-failure", serviceWorkers: "block" },
  projects: BROWSERS.flatMap(([browser, device]) =>
    GROUPS.flatMap(({ name, testMatch, workers: limit }) => {
      const server = SERVERS[name];
      if (server == null) throw new Error(`playwright.config.ts: the group ${name} of groups.ts has no server here`);
      const { port, path } = server;
      const files = testMatch.filter((file) => runsIn(file, browser));
      if (files.length === 0) return [];
      const workers = browser === "webkit" ? 1 : limit;
      return [
        {
          name: `${name}-${browser}`,
          ...(workers != null ? { workers } : {}),
          testMatch: files,
          // The tests of a file that do not need this browser (groups.ts).
          ...(browser === "chromium" ? {} : { grepInvert: browser === "firefox" ? /@chromium|@safari/ : /@chromium/ }),
          use: {
            ...device,
            baseURL: `http://127.0.0.1:${String(port)}${path ?? "/"}`,
          },
        },
      ];
    }),
  ),
  webServer: [
    ...(usesServerOf("player")
      ? [
          {
            command: `pnpm --dir packages/aula-player exec vite preview --config ${previewConfig} --outDir ${SPANISH_SITE} --port ${SPANISH_PORT} --strictPort --bypass-lock --host 127.0.0.1`,
            cwd: "../..",
            url: `http://127.0.0.1:${SPANISH_PORT}/`,
            reuseExistingServer: false,
            stdout: "pipe" as const,
            timeout: 60_000,
          },
        ]
      : []),
    ...(usesServerOf("pages")
      ? [
          {
            command: `pnpm --dir packages/aula-player exec vite preview --config ${previewConfig} --outDir ${PAGES_SITE} --port ${String(pages)} --strictPort --bypass-lock --host 127.0.0.1`,
            cwd: "../..",
            url: `http://127.0.0.1:${String(pages)}/`,
            reuseExistingServer: false,
            stdout: "pipe" as const,
            timeout: 60_000,
          },
        ]
      : []),
    ...(usesServerOf("site", "player")
      ? [
          {
            command: `pnpm --dir packages/aula-player exec vite preview --config ${previewConfig} --outDir ${FIXTURES_SITE} --port ${String(site)} --strictPort --bypass-lock --host 127.0.0.1`,
            cwd: "../..",
            url: `http://127.0.0.1:${String(site)}/`,
            reuseExistingServer: false,
            stdout: "pipe" as const,
            timeout: 60_000,
          },
          // The site of the fixtures with no isolation headers, as a static host serves it: only
          // isolation.spec.ts and voices-site.spec.ts use it (through ISOLATION_SITE).
          {
            command: `pnpm --dir packages/aula-player exec vite preview --outDir ${FIXTURES_SITE} --port ${isolation} --strictPort --bypass-lock --host 127.0.0.1`,
            cwd: "../..",
            url: ISOLATION_SITE,
            reuseExistingServer: false,
            stdout: "pipe" as const,
          },
        ]
      : []),
    ...(usesServerOf("base")
      ? [
          {
            command: `pnpm --dir packages/aula-player exec vite preview --config ${previewConfig} --outDir ${BASE_SITE} --base ${BASE_PATH} --port ${String(base)} --strictPort --bypass-lock --host 127.0.0.1`,
            cwd: "../..",
            url: `http://127.0.0.1:${String(base)}${BASE_PATH}`,
            reuseExistingServer: false,
            stdout: "pipe" as const,
            timeout: 60_000,
          },
        ]
      : []),
    ...(usesServerOf("offline")
      ? [
          {
            command: `pnpm --dir packages/aula-player exec vite preview --config ${previewConfig} --outDir ${OFFLINE_SITE} --port ${String(offline)} --strictPort --bypass-lock --host 127.0.0.1`,
            cwd: "../..",
            url: `http://127.0.0.1:${String(offline)}/`,
            reuseExistingServer: false,
            stdout: "pipe" as const,
            timeout: 60_000,
          },
        ]
      : []),
  ],
});
