import { aulaFiles } from "@beff/aula/node";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [aulaFiles()],
  test: { setupFiles: ["@beff/aula/vitest"] },
});
