import { defineConfig } from "vitest/config";

// One Vitest run from the workspace root over every aula package. Mocks are forbidden
// (.oxlintrc.json): tests pass plain fake DIY capabilities.
//
// Two projects. "node": every test in Node, with the engine loaded before each file. "dom": the
// render tests of the app (`*.dom.test.ts`, #1049) in happy-dom, a DOM with no browser; they do
// not use the engine, so they do not load it.
const DOM_TESTS = "packages/*/**/*.dom.test.ts";

export default defineConfig({
  test: {
    exclude: ["**/node_modules/**", "packages/web-tests/**", "**/dist/**"],
    // A test or a hook that hangs fails with its name in the log. A slow test sets its own, larger
    // timeout.
    testTimeout: 5_000,
    hookTimeout: 10_000,
    teardownTimeout: 10_000,
    // Each worker keeps its modules from file to file (Vitest's "Improving Performance" guide):
    // the engine, the G2P data and MathJax load one time for each worker, not for each file
    // (`loadEngine`, `initG2p` and `loadTex` keep their promise).
    isolate: false,
    projects: [
      {
        extends: true,
        test: {
          name: "node",
          include: ["packages/*/**/*.test.ts", "projects/**/*.test.ts", "examples/**/*.test.ts"],
          exclude: ["**/node_modules/**", "packages/web-tests/**", "**/dist/**", DOM_TESTS],
          // The engine loads on its first use (`loadEngine()`), not at its import.
          setupFiles: ["packages/dev-scripts/engine-setup.ts"],
        },
      },
      {
        extends: true,
        test: {
          name: "dom",
          include: [DOM_TESTS],
          environment: "happy-dom",
        },
      },
    ],
  },
});
