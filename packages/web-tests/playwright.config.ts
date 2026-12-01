import { defineConfig, devices } from "@playwright/test";

const node = 8765;
const pages = 8766;

// The web app in Chromium, in both of its builds:
// - "node": packages/aula-web-node, served by `aula web` from the examples workspace (examples/), which
//   also narrates (POST /speak, Kokoro on the CPU in CI).
// - "pages": packages/aula-web-pages, the GitHub Pages build, served as static files. CI has no WebGPU, so its tests
//   choose a narration server in the settings and answer it with a fake narrator.
export default defineConfig({
  testDir: "tests",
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
      command: `pnpm aula web --port ${String(node)}`,
      cwd: "../../examples",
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
