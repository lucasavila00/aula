// The Vite configuration of the Storybook: Tailwind CSS for the app's stylesheets (player and
// cloud) and the shared React Compiler plugin (ADR 28) for the Storybook's React source and the
// aula-cloud client pages it renders. Vendored Kumo is not compiled.
import tailwindcss from "@tailwindcss/vite";
import { reactCompiler } from "aula-engine/web";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [
    reactCompiler(/\/packages\/(?:aula-cloud-client|aula-storybook)\/src\/(?!kumo\/)[^?]*\.tsx?$/),
    tailwindcss(),
  ],
});
