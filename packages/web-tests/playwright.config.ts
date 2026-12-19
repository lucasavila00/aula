import { fileURLToPath } from "node:url";

import { defineConfig, devices } from "@playwright/test";

import { BASE_PATH, BASE_SITE, FIXTURES_SITE, ISOLATION_SITE, OFFLINE_SITE, PAGES_SITE } from "./sites.ts";

const node = 8765;
const spanish = 8771;
const pages = 8766;
const site = 8767;
const base = 8768;
const offline = 8769;
const isolation = new URL(ISOLATION_SITE).port;
/** The Vite config of the preview servers of the built sites: it sends the isolation headers, as
 * `aula web` does (vite-preview.config.ts). The isolation server below has none. */
const previewConfig = fileURLToPath(new URL("vite-preview.config.ts", import.meta.url));

// The web app in Chromium, Firefox and WebKit (the engine of Safari). `aula web` and `aula site`
// serve the same files (ADR 04): shared.spec.ts runs on `aula web` (the node group); the files of
// the site are checked by site.test.ts of @beff/aula-cli and isolation.spec.ts plays its videos.
// - "node": `aula web` in fixtures. shared.spec.ts, and what only `aula web` does: the files of its
//   asset cache (node.spec.ts: the page narrates with the real aula-voice worker, with the weight
//   file from the server; voices.spec.ts and settings-menu.spec.ts; pool.spec.ts;
//   responsive.spec.ts: the layout of the page on a phone, a tablet and a desktop).
//   The HTTP answers of `aula web` (its routes, headers and files) need no browser: web.test.ts of
//   @beff/aula-cli checks them.
// - "edit": the same server as "node" (`aula web` in fixtures, its port), after the node project of
//   its browser. Its tests (edit.spec.ts) write broken chapter and kit files into fixtures/ while
//   that server serves them (#1304), so nothing may read it while a file is broken. The other
//   groups read built sites, not those files, so they can run next to it.
// - "pages": the site of fixtures/pages/. Its tests put a fake narrator in
//   place of the narrator worker (aula-voice), so CI downloads no model.
// - "site": the site of the fixtures, made by `aula site` in fixtures.
//   playback.spec.ts plays one example on it through each path of the player, with a fake
//   narrator that the test controls; isolation.spec.ts (on its own server, with no isolation
//   headers) the service worker of a static host and the error screen of a page that is not
//   isolated, and voices-site.spec.ts the same error. seek-bar.spec.ts checks the ready parts of the seek bar;
//   no-dispose.spec.ts builds a video with no `Symbol.dispose`, as in Safari (#1047); speed.spec.ts
//   plays a video at 2× (#1151); downloads.spec.ts serves the site from a server of its own that
//   breaks the answer for the weight file (#1530); bundles.spec.ts serves the bundle of a video from
//   another folder, or with a manifest that the player refuses; player-package.spec.ts plays two
//   bundles from the packed @beff/aula-player under another path, as a host of players serves it;
//   library.spec.ts the page of a series and the link "All videos" (#1642).
// - "cloud": aula-cloud, with the site of the fixtures, one test at a time (both use the ports of
//   `aula-cloud dev` and Keycloak) in one worker, which packs the packages and starts Keycloak one
//   time (cloud-setup.ts). cloud.spec.ts installs the packed @beff/aula-cloud as `aula-cloud init`
//   writes it, runs `aula-cloud dev` (Wrangler) with a Keycloak in Docker, uploads sites through
//   its MCP tool and plays a link, then pushes a repository in git, which the app builds in Containers,
//   and publishes it; cloud-upgrade.spec.ts upgrades such an install to a next version. It is the
//   first group: the slowest, it starts first, and the other groups run on the other worker.
// - "base": the site of fixtures/series, served under a base path (`--base`). routes.spec.ts
//   opens the URL of each video, and moves back and forward between the list and the videos;
//   deep-links.spec.ts opens the links to a chapter and a time.
// - "offline": the site of a project with music, made with `aula site --copy-assets`.
//   offline.spec.ts plays it with the real narrator and the hosts of aula blocked (#958).
//
// build-sites.ts builds the 4 sites, all at the same time, before Playwright starts (the `test`
// script, and a step of CI). Here `vite preview` only serves them: a site that is not built stops
// its server with an error.
// The sites are served by `vite preview` with `appType: "mpa"` (aula-player's vite.ts): as a static
// host, it answers a path that is not a file of the site with 404, not with a page.
//
// A project is `<group>-<browser>`, for example `pages-firefox`. `--project '*-firefox'` runs all
// the tests in one browser. Chromium's headless shell, like Safari, refuses unmuted play() without
// a user gesture, so the autoplay test means something there too.
type Browser = "chromium" | "firefox" | "webkit";
const BROWSERS: readonly [Browser, (typeof devices)[string]][] = [
  ["chromium", devices["Desktop Chrome"]],
  ["firefox", devices["Desktop Firefox"]],
  ["webkit", devices["Desktop Safari"]],
];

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
const runsIn = (file: string, browser: Browser): boolean => (BROWSERS_OF[file] ?? ["chromium"]).includes(browser);

const GROUPS: {
  name: string;
  port: number | string;
  path?: string | null | undefined;
  after?: string | null | undefined;
  workers?: number | null | undefined;
  testMatch: string[];
}[] = [
  { name: "cloud", port: site, workers: 1, testMatch: ["cloud.spec.ts", "cloud-upgrade.spec.ts"] },
  {
    name: "node",
    port: node,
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
  { name: "edit", port: node, after: "node", testMatch: ["edit.spec.ts"] },
  {
    name: "pages",
    port: pages,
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
    port: site,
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
  { name: "base", port: base, path: BASE_PATH, testMatch: ["routes.spec.ts", "deep-links.spec.ts"] },
  { name: "offline", port: offline, testMatch: ["offline.spec.ts"] },
];

export default defineConfig({
  testDir: "tests",
  // A stuck test fails after 1 minute. The slowest test with no limit of its own takes about 40 s
  // in CI; a test that needs more (a build from scratch, a long playback) sets its own limit.
  timeout: 60_000,
  // In CI, the job of one shard of one browser, setup included, fails after 10 minutes (#966). A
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
    GROUPS.flatMap(({ name, port, path, testMatch, after, workers }) => {
      const files = testMatch.filter((file) => runsIn(file, browser));
      if (files.length === 0) return [];
      return [
        {
          name: `${name}-${browser}`,
          ...(after != null ? { dependencies: [`${after}-${browser}`] } : {}),
          ...(workers != null ? { workers } : {}),
          testMatch: files,
          use: { ...device, baseURL: `http://127.0.0.1:${String(port)}${path ?? "/"}` },
        },
      ];
    }),
  ),
  webServer: [
    {
      command: `pnpm aula web --port ${String(node)}`,
      cwd: "../../fixtures",
      url: `http://127.0.0.1:${String(node)}/`,
      reuseExistingServer: false,
      stdout: "pipe",
      timeout: 120_000,
    },
    {
      command: `pnpm aula web --port ${String(spanish)}`,
      cwd: "../../fixtures/language-es",
      url: `http://127.0.0.1:${String(spanish)}/`,
      reuseExistingServer: false,
      stdout: "pipe",
      timeout: 120_000,
    },
    {
      command: `pnpm --dir packages/aula-player exec vite preview --config ${previewConfig} --outDir ${PAGES_SITE} --port ${String(pages)} --strictPort --bypass-lock --host 127.0.0.1`,
      cwd: "../..",
      url: `http://127.0.0.1:${String(pages)}/`,
      reuseExistingServer: false,
      stdout: "pipe",
      timeout: 60_000,
    },
    {
      command: `pnpm --dir packages/aula-player exec vite preview --config ${previewConfig} --outDir ${FIXTURES_SITE} --port ${String(site)} --strictPort --bypass-lock --host 127.0.0.1`,
      cwd: "../..",
      url: `http://127.0.0.1:${String(site)}/`,
      reuseExistingServer: false,
      stdout: "pipe",
      timeout: 60_000,
    },
    {
      command: `pnpm --dir packages/aula-player exec vite preview --config ${previewConfig} --outDir ${BASE_SITE} --base ${BASE_PATH} --port ${String(base)} --strictPort --bypass-lock --host 127.0.0.1`,
      cwd: "../..",
      url: `http://127.0.0.1:${String(base)}${BASE_PATH}`,
      reuseExistingServer: false,
      stdout: "pipe",
      timeout: 60_000,
    },
    {
      command: `pnpm --dir packages/aula-player exec vite preview --config ${previewConfig} --outDir ${OFFLINE_SITE} --port ${String(offline)} --strictPort --bypass-lock --host 127.0.0.1`,
      cwd: "../..",
      url: `http://127.0.0.1:${String(offline)}/`,
      reuseExistingServer: false,
      stdout: "pipe",
      timeout: 60_000,
    },
    // The site of the fixtures with no isolation headers, as a static host serves it: only
    // isolation.spec.ts and voices-site.spec.ts use it (through ISOLATION_SITE).
    {
      command: `pnpm --dir packages/aula-player exec vite preview --outDir ${FIXTURES_SITE} --port ${isolation} --strictPort --bypass-lock --host 127.0.0.1`,
      cwd: "../..",
      url: ISOLATION_SITE,
      reuseExistingServer: false,
      stdout: "pipe",
    },
  ],
});
