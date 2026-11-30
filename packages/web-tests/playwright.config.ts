import { defineConfig, devices } from "@playwright/test";

import { EXAMPLES } from "./examples.ts";

const port = 8765;

export default defineConfig({
  testDir: "tests",
  // The examples build from scratch: their outputs go first.
  globalSetup: "./clean.ts",
  // One build from scratch: Kokoro narration and the renders take a while.
  timeout: 5 * 60_000,
  workers: 1,
  reporter: [["list"]],
  use: { baseURL: `http://127.0.0.1:${port}`, trace: "retain-on-failure" },
  // Chromium's headless shell installs much faster than WebKit and, like Safari, refuses
  // unmuted play() without a user gesture, so the autoplay test still means something.
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    // The Node server from the repository root, listing only the examples.
    command: `pnpm lonim web --port ${port} ${EXAMPLES.map((example) => example.slug).join(" ")}`,
    cwd: "../..",
    url: `http://127.0.0.1:${port}/`,
    reuseExistingServer: false,
    stdout: "pipe",
    timeout: 120_000,
  },
});
