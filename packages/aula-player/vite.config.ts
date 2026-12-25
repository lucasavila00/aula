import { fileURLToPath } from "node:url";

import { appBuild } from "./vite.ts";
import { defineConfig } from "vite";

const here = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig(appBuild({ root: here("."), outDir: here("../aula-cli/web/site") }));
