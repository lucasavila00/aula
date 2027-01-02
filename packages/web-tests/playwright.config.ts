import { defineConfig, devices } from "@playwright/test";

import { type Browser, GROUPS, runsIn, selectedGroups } from "./groups.ts";
import { BASE_PATH, BASE_SITE, FIXTURES_SITE, OFFLINE_SITE, PAGES_SITE, SPANISH_PORT, SPANISH_SITE } from "./sites.ts";

const pages = 8766;
const site = 8767;
const base = 8768;
const offline = 8769;

// The web app in Chromium, Firefox and WebKit (the engine of Safari), on sites that `aula build` made.
// - "player": the site of the fixtures, the same as "site". landing.spec.ts: the landing page and the
//   media files in a page; first-screen.spec.ts: the thumbnail and the large play button;
//   first-play.spec.ts: a page that speaks with the real voice worker;
//   settings-menu.spec.ts; responsive.spec.ts: the layout of the
//   page on a phone, a tablet and a desktop. spanish.spec.ts plays the site of the Spanish fixture;
//   end-screen.spec.ts: the next video at the end of a video, of its article and of its slides.
// - "pages": the site of fixtures/pages/. Its tests put a fake voice in
//   place of the voice worker (fake-voice.ts), so CI downloads no model.
// - "site": the site of the fixtures, made by `aula build` in fixtures.
//   playback.spec.ts plays one example on it through each path of the player, with a fake
//   voice that the test controls; seek-bar.spec.ts checks the ready parts of the seek bar;
//   no-dispose.spec.ts loads a video with no `Symbol.dispose`, as in Safari (#1047); speed.spec.ts
//   plays a video at 3× and at 2× (#1151); downloads.spec.ts serves the site from a server of its own that
//   breaks the answer for the weight file (#1530); player-package.spec.ts plays two
//   videos, one with clips, from files at other paths, as a host of players serves them;
//   library.spec.ts the page of a playlist and the link "All videos" (#1642).
// - "golden": golden.spec.ts compares frames of the player with their pictures, on a server of the test.
// - "cloud": aula-cloud, one test at a time (it uses the ports of the servers and of Keycloak) in one worker,
//   which starts Keycloak in Docker one time (cloud-setup.ts). cloud.spec.ts runs the Docker images of the
//   servers (`pnpm build:cloud-images`) with the speech server kokoro-native-en, pushes a repository in git,
//   which the server builds, plays the links and publishes it. cloud-sign-in.spec.ts: the sign-in of the
//   server. cloud-conformance.spec.ts: the official MCP tests against the server.
// - "one-vm": one-vm.spec.ts installs aula-cloud with deploy/one-vm/, with the same two images, and puts a backup back.
// - "cloud-app": the web app and the card of aula-cloud with a server of the test (cloud-app.spec.ts), the card in each browser (card.spec.ts), its rows that open
//   a page (cloud-rows.spec.ts), and the layout of the page of a video (video-page.spec.ts). It needs no image and no Keycloak, so it is not in the group "cloud".
// - "base": the site of fixtures/playlist, served under a base path (`--base`). routes.spec.ts
//   opens the URL of each video, and moves back and forward between the list and the videos;
//   deep-links.spec.ts opens the links to a chapter and a time.
// - "offline": the site of a project with music, made with `aula build --copy-cdn`.
//   offline.spec.ts plays it with the real voice and the hosts of aula blocked (#958).
//   prebuilt.spec.ts plays the site of the same project with its speech in it (`--prebuilt`).
//   sounds.spec.ts opens the page of `aula speak` and of `aula music` from the disk.
// - "voice": a page that speaks a text with `loadVoice` of @beff/aula-voice (voice.spec.ts), and its sound output alone (sound-output.spec.ts), on a server of the test.
//
// build-sites.ts builds the sites that the selected groups read, all at the same time, before
// Playwright starts (the `test` script, and a step of CI). Here `vite preview` only serves them,
// and only the servers of the selected groups start: a site that is not built stops its server
// with an error.
// The sites are served by `vite preview` with `appType: "mpa"` (aula-player's vite.config.ts): as a static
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
  "one-vm": { port: site },
  "cloud-app": { port: pages },
  player: { port: site },
  pages: { port: pages },
  site: { port: site },
  golden: { port: site },
  base: { port: base, path: BASE_PATH },
  offline: { port: offline },
  voice: { port: offline },
};

/** The groups that the run selects: only the servers that their projects read start. */
const SELECTED = selectedGroups(process.argv.slice(2));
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
  // A failed test keeps its trace, and a picture of its end. The trace has no film: to record it takes a large part of the time
  // of a test on a computer with no GPU, also of a test that passes.
  use: { trace: { mode: "retain-on-failure", screenshots: false }, screenshot: "only-on-failure" },
  projects: BROWSERS.flatMap(([browser, device]) =>
    GROUPS.flatMap(({ name, testMatch, workers: limit, fullyParallel }) => {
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
          fullyParallel: fullyParallel === true,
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
            command: `pnpm --filter @beff/aula-player exec vite preview --outDir ${SPANISH_SITE} --port ${SPANISH_PORT} --strictPort --bypass-lock --host 127.0.0.1`,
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
            command: `pnpm --filter @beff/aula-player exec vite preview --outDir ${PAGES_SITE} --port ${String(pages)} --strictPort --bypass-lock --host 127.0.0.1`,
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
            command: `pnpm --filter @beff/aula-player exec vite preview --outDir ${FIXTURES_SITE} --port ${String(site)} --strictPort --bypass-lock --host 127.0.0.1`,
            cwd: "../..",
            url: `http://127.0.0.1:${String(site)}/`,
            reuseExistingServer: false,
            stdout: "pipe" as const,
            timeout: 60_000,
          },
        ]
      : []),
    ...(usesServerOf("base")
      ? [
          {
            command: `pnpm --filter @beff/aula-player exec vite preview --outDir ${BASE_SITE} --base ${BASE_PATH} --port ${String(base)} --strictPort --bypass-lock --host 127.0.0.1`,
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
            command: `pnpm --filter @beff/aula-player exec vite preview --outDir ${OFFLINE_SITE} --port ${String(offline)} --strictPort --bypass-lock --host 127.0.0.1`,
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
