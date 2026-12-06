import { defineConfig, devices } from "@playwright/test";

import { EXAMPLES_SITE, EXAMPLES_TITLE, PROJECTS_SITE } from "./sites.ts";

const node = 8765;
const pages = 8766;
const site = 8767;

// The web app in Chromium, in both of its builds:
// - "node": packages/aula-web-node, served by `aula web examples` (the example projects). The
//   page narrates with the real aula-voice worker, with the weight file from the server.
//   zip.spec.ts runs in both builds, with a fake narrator (click-browser.ts).
// - "pages": packages/aula-web-pages, the GitHub Pages build, served as static files. Its tests put a fake narrator
//   in place of the narrator worker (aula-voice), so CI downloads no model.
export default defineConfig({
  testDir: "tests",
  // One build from scratch: the narration takes a while.
  timeout: 5 * 60_000,
  workers: 1,
  reporter: [["list"]],
  use: { trace: "retain-on-failure" },
  // Chromium's headless shell installs much faster than WebKit and, like Safari, refuses
  // unmuted play() without a user gesture, so the autoplay test still means something.
  projects: [
    {
      name: "node",
      testMatch: ["node.spec.ts", "zip.spec.ts", "captions.spec.ts"],
      use: { ...devices["Desktop Chrome"], baseURL: `http://127.0.0.1:${String(node)}` },
    },
    {
      name: "pages",
      testMatch: [
        "pages.spec.ts",
        "workers.spec.ts",
        "smooth.spec.ts",
        "sound.spec.ts",
        "players.spec.ts",
        "zip.spec.ts",
      ],
      use: { ...devices["Desktop Chrome"], baseURL: `http://127.0.0.1:${String(pages)}` },
    },
    {
      name: "site",
      testMatch: ["site.spec.ts"],
      use: { ...devices["Desktop Chrome"], baseURL: `http://127.0.0.1:${String(site)}` },
    },
  ],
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
  ],
});
