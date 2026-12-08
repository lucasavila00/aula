import { defineConfig, devices } from "@playwright/test";

import { BASE_PATH, BASE_SITE, EXAMPLES_SITE, EXAMPLES_TITLE, OFFLINE_SITE, PROJECTS_SITE } from "./sites.ts";

const node = 8765;
const pages = 8766;
const site = 8767;
const base = 8768;
const offline = 8769;

// The web app in Chromium, Firefox and WebKit (the engine of Safari), in both of its builds:
// - "node": packages/aula-web-node, served by `aula web examples` (the example projects). The
//   page narrates with the real aula-voice worker, with the weight file from the server.
//   zip.spec.ts runs in both builds, with a fake narrator (click-browser.ts).
// - "pages": packages/aula-web-pages, the GitHub Pages build, served as static files. Its tests put a fake narrator
//   in place of the narrator worker (aula-voice), so CI downloads no model.
// - "site": the site of the examples, made by `aula site examples`. playback.spec.ts plays one
//   example on it through each path of the player, with a fake narrator that the test controls.
//   wake.spec.ts checks the screen wake lock of the player there.
// - "base": the site of examples/playlist, served under a base path (`--base`). routes.spec.ts
//   opens the URL of each video, and moves back and forward between the list and the videos.
// - "offline": the site of a project with music, made with `aula site --copy-assets`.
//   offline.spec.ts plays it with the real narrator and the hosts of aula blocked (#958).
//
// Each group runs in each browser: a project is `<group>-<browser>`, for example `pages-firefox`.
// `--project '*-firefox'` runs all the tests in one browser. CI has one job for each browser.
// Chromium's headless shell, like Safari, refuses unmuted play() without a user gesture, so the
// autoplay test means something there too.
const BROWSERS = {
  chromium: devices["Desktop Chrome"],
  firefox: devices["Desktop Firefox"],
  webkit: devices["Desktop Safari"],
};

const GROUPS = [
  {
    name: "node",
    port: node,
    testMatch: [
      "node.spec.ts",
      "zip.spec.ts",
      "captions.spec.ts",
      "kit-logo.spec.ts",
      "pool.spec.ts",
      "isolation-node.spec.ts",
      "voices.spec.ts",
    ],
  },
  {
    name: "pages",
    port: pages,
    testMatch: [
      "pages.spec.ts",
      "workers.spec.ts",
      "smooth.spec.ts",
      "render-budget.spec.ts",
      "sound.spec.ts",
      "sampler.spec.ts",
      "zip.spec.ts",
      "audio-ready.spec.ts",
      "clock.spec.ts",
    ],
  },
  {
    name: "site",
    port: site,
    testMatch: [
      "site.spec.ts",
      "playback.spec.ts",
      "kit-logo.spec.ts",
      "golden.spec.ts",
      "wake.spec.ts",
      "isolation.spec.ts",
      "picture-textures.spec.ts",
      "voices-site.spec.ts",
    ],
  },
  { name: "base", port: base, path: BASE_PATH, testMatch: ["routes.spec.ts"] },
  { name: "offline", port: offline, testMatch: ["offline.spec.ts"] },
];

export default defineConfig({
  testDir: "tests",
  // One build from scratch: the narration takes a while.
  timeout: 5 * 60_000,
  // In CI, one shard of one browser runs its tests in about 4 minutes: a run that hangs stops at
  // 10 minutes. A local run of every browser takes longer: no limit there.
  globalTimeout: process.env.CI ? 10 * 60_000 : 0,
  workers: 1,
  reporter: [["list"]],
  // A service worker (the cross-origin isolation of #933) hides the page's requests from
  // `page.route`, and loads the page again one time. Only isolation.spec.ts allows it.
  use: { trace: "retain-on-failure", serviceWorkers: "block" },
  projects: Object.entries(BROWSERS).flatMap(([browser, device]) =>
    GROUPS.map(({ name, port, path = "/", testMatch }) => ({
      name: `${name}-${browser}`,
      testMatch,
      use: { ...device, baseURL: `http://127.0.0.1:${String(port)}${path}` },
    })),
  ),
  webServer: [
    {
      command: `pnpm aula web examples --port ${String(node)}`,
      cwd: "../..",
      url: `http://127.0.0.1:${String(node)}/`,
      reuseExistingServer: false,
      stdout: "pipe",
      timeout: 120_000,
    },
    {
      command: `pnpm aula site projects ${PROJECTS_SITE} && pnpm --dir packages/aula-web-pages exec vite preview --outDir ${PROJECTS_SITE} --port ${String(pages)} --strictPort --bypass-lock --host 127.0.0.1`,
      cwd: "../..",
      url: `http://127.0.0.1:${String(pages)}/`,
      reuseExistingServer: false,
      stdout: "pipe",
      timeout: 5 * 60_000,
    },
    {
      command: `pnpm aula site examples ${EXAMPLES_SITE} --title "${EXAMPLES_TITLE}" && pnpm --dir packages/aula-web-pages exec vite preview --outDir ${EXAMPLES_SITE} --port ${String(site)} --strictPort --bypass-lock --host 127.0.0.1`,
      cwd: "../..",
      url: `http://127.0.0.1:${String(site)}/`,
      reuseExistingServer: false,
      stdout: "pipe",
      timeout: 5 * 60_000,
    },
    {
      command: `pnpm aula site examples/playlist ${BASE_SITE} --base ${BASE_PATH} && pnpm --dir packages/aula-web-pages exec vite preview --outDir ${BASE_SITE} --base ${BASE_PATH} --port ${String(base)} --strictPort --bypass-lock --host 127.0.0.1`,
      cwd: "../..",
      url: `http://127.0.0.1:${String(base)}${BASE_PATH}`,
      reuseExistingServer: false,
      stdout: "pipe",
      timeout: 5 * 60_000,
    },
    {
      command: `pnpm aula site packages/aula-cli-src/src/fixtures/offline-site ${OFFLINE_SITE} --copy-assets && pnpm --dir packages/aula-web-pages exec vite preview --outDir ${OFFLINE_SITE} --port ${String(offline)} --strictPort --bypass-lock --host 127.0.0.1`,
      cwd: "../..",
      url: `http://127.0.0.1:${String(offline)}/`,
      reuseExistingServer: false,
      stdout: "pipe",
      timeout: 5 * 60_000,
    },
  ],
});
