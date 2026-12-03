import { defineConfig, devices } from "@playwright/test";

const node = 8765;
const pages = 8766;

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
      testMatch: ["node.spec.ts", "zip.spec.ts"],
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
      command: `pnpm exec vite preview --port ${String(pages)} --strictPort --host 127.0.0.1`,
      cwd: "../aula-web-pages",
      url: `http://127.0.0.1:${String(pages)}/`,
      reuseExistingServer: false,
      stdout: "pipe",
      timeout: 120_000,
    },
  ],
});
