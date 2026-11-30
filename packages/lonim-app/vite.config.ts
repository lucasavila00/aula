import { defineConfig } from "vite";

// The build goes into @beff/lonim-cli, which serves it (`lonim web`) and ships it in its
// npm package.
export default defineConfig({
  build: {
    outDir: "../lonim-cli/web/app",
    emptyOutDir: true,
  },
});
