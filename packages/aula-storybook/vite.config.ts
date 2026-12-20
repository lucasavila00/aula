// The Vite configuration of the Storybook: the one Tailwind build of the repository
// (generated/app.css of aula-ui, #2156) copied as aula-app.css, and the shared React Compiler
// plugin (ADR 35) for the Storybook's React source, the aula-cloud client pages it renders and
// aula-ui. Vendored Kumo is not compiled.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { reactCompiler } from "aula-engine/web";
import { defineConfig, type Plugin } from "vite";

const STYLESHEET = fileURLToPath(new URL("../aula-ui/generated/app.css", import.meta.url));
const read = (): string => readFileSync(STYLESHEET, "utf8");

/** Serves the one stylesheet in the dev server, and copies it into the static build. */
function stylesheet(): Plugin {
  return {
    name: "aula-storybook-stylesheet",
    configureServer(server) {
      server.middlewares.use("/aula-app.css", (_request, response) => {
        response.setHeader("Content-Type", "text/css; charset=utf-8");
        response.end(read());
      });
    },
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "aula-app.css", source: read() });
    },
  };
}

export default defineConfig({
  plugins: [
    reactCompiler(/\/packages\/(?:aula-cloud-client|aula-storybook|aula-ui)\/src\/(?!kumo\/)[^?]*\.tsx?$/),
    stylesheet(),
  ],
});
