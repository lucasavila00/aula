// `pnpm check:sources`: each path in a paragraph's `sources` is a file of the repository, for
// every project of projects/ (each folder with index.ts).
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { isProjectDefinition, type ProjectDefinition } from "@beff/aula";
import { missingSources } from "@beff/aula-method";

const root = path.dirname(import.meta.dirname);
const projects: ProjectDefinition[] = [];
for (const name of readdirSync(path.join(root, "projects")).toSorted()) {
  const file = path.join(root, "projects", name, "index.ts");
  if (!existsSync(file)) continue;
  const module: unknown = await import(pathToFileURL(file).href);
  const project: unknown = typeof module === "object" && module !== null ? Reflect.get(module, "default") : undefined;
  if (!isProjectDefinition(project)) throw new Error(`the default export of ${file} is not made by defineProject`);
  projects.push(project);
}
const missing = missingSources(projects, { root, exists: (file) => existsSync(path.join(root, file)) });
for (const message of missing) console.error(message);
process.exitCode = missing.length > 0 ? 1 : 0;
