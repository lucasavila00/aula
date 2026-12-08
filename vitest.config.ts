import { defineConfig } from "vitest/config";

// One Vitest run from the workspace root over every aula package. Mocks are forbidden
// (.oxlintrc.json): tests pass plain fake DIY capabilities.
export default defineConfig({
  test: {
    include: ["packages/*/**/*.test.ts", "projects/**/*.test.ts", "examples/**/*.test.ts"],
    exclude: ["**/node_modules/**", "packages/web-tests/**", "**/dist/**"],
    // The engine loads on its first use (`loadEngine()`), not at its import.
    setupFiles: ["packages/dev-scripts/engine-setup.ts"],
    // A test or a hook that hangs fails with its name in the log. A slow test sets its own, larger
    // timeout.
    testTimeout: 5_000,
    hookTimeout: 10_000,
    teardownTimeout: 10_000,
  },
});
