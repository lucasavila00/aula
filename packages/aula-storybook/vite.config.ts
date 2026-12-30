// The Vite configuration of the Storybook: its stylesheet aula-app.css, with the
// classes of the player, of the aula-cloud web app and of the stories, and the shared React Compiler
// plugin (ADR 35) for the Storybook's React source, the aula-cloud client pages it renders and
// aula-ui. Vendored Kumo is not compiled.
import { CLASSES as PLAYER_CLASSES } from "@beff/aula-player/classes";
import { CLASSES as CLOUD_CLASSES } from "aula-cloud-client/classes";
import { reactCompiler } from "aula-ui/web-build";
import { stylesheet } from "aula-ui/stylesheet";
import { defineConfig, type Plugin } from "vite";

const CLASSES = { folder: import.meta.dirname, files: ["src", ".storybook"] };
const styles = (): Promise<string> => stylesheet(CLASSES, PLAYER_CLASSES, CLOUD_CLASSES);

/** Serves the stylesheet in the dev server, and writes it into the static build. */
function appStyles(): Plugin {
  return {
    name: "aula-storybook-stylesheet",
    async configureServer(server) {
      const css = await styles();
      server.middlewares.use("/aula-app.css", (_request, response) => {
        response.setHeader("Content-Type", "text/css; charset=utf-8");
        response.end(css);
      });
    },
    async generateBundle() {
      this.emitFile({ type: "asset", fileName: "aula-app.css", source: await styles() });
    },
  };
}

export default defineConfig({
  plugins: [reactCompiler(), appStyles()],
});
