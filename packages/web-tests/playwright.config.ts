import { defineConfig, devices } from "@playwright/test";

const node = 8765;
const pages = 8766;

// The web app in Chromium, in both of its builds:
// - "node": packages/lonim-web-node, served by `lonim web` from the repository root, which
//   also narrates (POST /speak, Kokoro on the CPU in CI).
// - "pages": packages/lonim-web-pages, the GitHub Pages build, served as static files. CI has no WebGPU, so its tests
//   choose a narration server in the settings and answer it with a fake narrator.
export default defineConfig({
  testDir: "tests",
  // The examples build from scratch: their outputs go first.
  globalSetup: "./clean.ts",
  // One build from scratch: Kokoro narration takes a while.
  timeout: 5 * 60_000,
  workers: 1,
  reporter: [["list"]],
  use: { trace: "retain-on-failure" },
  // Chromium's headless shell installs much faster than WebKit and, like Safari, refuses
  // unmuted play() without a user gesture, so the autoplay test still means something.
  projects: [
    {
      name: "node",
      testMatch: "node.spec.ts",
      use: { ...devices["Desktop Chrome"], baseURL: `http://127.0.0.1:${String(node)}` },
    },
    {
      name: "pages",
      testMatch: "pages.spec.ts",
      use: { ...devices["Desktop Chrome"], baseURL: `http://127.0.0.1:${String(pages)}` },
    },
  ],
  webServer: [
    {
      command: `pnpm lonim web --port ${String(node)}`,
      cwd: "../..",
      url: `http://127.0.0.1:${String(node)}/`,
      reuseExistingServer: false,
      stdout: "pipe",
      timeout: 120_000,
    },
    {
      command: `pnpm exec vite preview --port ${String(pages)} --strictPort --host 127.0.0.1`,
      cwd: "../lonim-web-pages",
      url: `http://127.0.0.1:${String(pages)}/`,
      reuseExistingServer: false,
      stdout: "pipe",
      timeout: 120_000,
    },
  ],
});
