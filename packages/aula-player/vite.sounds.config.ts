import { fileURLToPath } from "node:url";

import { defineConfig } from "vite";

import { soundsBuild } from "./vite.ts";

const here = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig(soundsBuild({ root: here("."), outDir: here("../aula-cli/web/sounds") }));
