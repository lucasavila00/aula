import { fileURLToPath } from "node:url";

import { appBuild } from "aula-app/vite";
import { defineConfig } from "vite";

const here = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig(
  appBuild({ root: here("."), outDir: here("../aula-cli-src/web/site"), base: "./", weights: "beside" }),
);
