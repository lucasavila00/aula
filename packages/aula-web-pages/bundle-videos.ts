// Makes the project zip of each real video of this repository (each folder of projects/ with
// index.ts) with `aula bundle projects/<name>`, into public/videos/, with videos/index.json, the list that
// the page shows (src/videos.ts). Vite copies public/ into the build. `pnpm build` runs it first.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { slugOf } from "@beff/aula/run";

import { type VideoList, VIDEO_LIST, videoZip } from "./src/videos.ts";

const root = fileURLToPath(new URL("../..", import.meta.url));
const cli = fileURLToPath(new URL("../aula-cli/src/cli.ts", import.meta.url));
const out = (path: string): string => fileURLToPath(new URL(`public/${path}`, import.meta.url));

/** The folder and the title of each project of projects/ (each folder with index.ts), in the order
 * of the folder names. The modules are imported at run time, so this package's types do not cover
 * the chapters. */
async function projects(): Promise<{ folder: string; title: string }[]> {
  const found: { folder: string; title: string }[] = [];
  for (const name of readdirSync(new URL("../../projects/", import.meta.url)).toSorted()) {
    const file = new URL(`../../projects/${name}/index.ts`, import.meta.url);
    if (!existsSync(file)) continue;
    const module: { default?: unknown } = await import(file.href);
    const project = module.default;
    if (typeof project !== "object" || project === null || !("title" in project) || typeof project.title !== "string")
      throw new Error(`projects/${name}/index.ts: the default export must be a project with a title`);
    found.push({ folder: `projects/${name}`, title: project.title });
  }
  return found;
}

const found = await projects();
rmSync(out("videos"), { recursive: true, force: true });
mkdirSync(out("videos"), { recursive: true });
for (const { folder, title } of found) {
  execFileSync(process.execPath, [cli, "bundle", folder, out(videoZip(slugOf(title)))], {
    cwd: root,
    stdio: "inherit",
  });
}
const list: VideoList = { videos: found.map(({ title }) => ({ slug: slugOf(title), title })) };
writeFileSync(out(VIDEO_LIST), `${JSON.stringify(list, null, 2)}\n`);
