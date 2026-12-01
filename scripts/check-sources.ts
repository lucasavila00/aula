// `pnpm check:sources`: each path in a paragraph's `sources` is a file of the repository, for every
// project of the workspace entry (the real videos and the examples).
import { existsSync } from "node:fs";
import path from "node:path";
import { missingSources } from "@beff/aula-method";
import { theme } from "example-kit";
import projects from "../videos.ts";

const root = path.dirname(import.meta.dirname);
const missing = missingSources(projects, { root, theme, exists: (file) => existsSync(path.join(root, file)) });
for (const message of missing) console.error(message);
process.exitCode = missing.length > 0 ? 1 : 0;
