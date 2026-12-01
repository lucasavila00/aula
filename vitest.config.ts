import { defineConfig } from "vitest/config";

// One Vitest run from the workspace root over every aula package. Mocks are forbidden
// (.oxlintrc.json): tests pass plain fake DIY capabilities.
export default defineConfig({
  test: {
    include: ["packages/*/**/*.test.ts", "projects/**/*.test.ts", "examples/**/*.test.ts"],
    exclude: ["**/node_modules/**", "packages/web-tests/**", "**/dist/**"],
    // The engine loads on its first use (`loadEngine()`), not at its import.
    setupFiles: ["packages/dev-scripts/engine-setup.ts"],
  },
});
