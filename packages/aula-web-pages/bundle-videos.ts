// Makes the project zip of each real video of this repository (the default export of
// projects/index.ts) with `aula bundle`, into public/videos/, with videos/index.json, the list that
// the page shows (src/videos.ts). Vite copies public/ into the build. `pnpm build` runs it first.
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { slugOf } from "@beff/aula/run";

import { type VideoList, VIDEO_LIST, videoZip } from "./src/videos.ts";

const root = fileURLToPath(new URL("../..", import.meta.url));
const cli = fileURLToPath(new URL("../aula-cli/src/cli.ts", import.meta.url));
const out = (path: string): string => fileURLToPath(new URL(`public/${path}`, import.meta.url));

/** The titles of the projects of projects/index.ts, in its order. The module is imported at run
 * time, so this package's types do not cover the chapters. */
async function titles(): Promise<string[]> {
  const module: { default?: unknown } = await import(new URL("../../projects/index.ts", import.meta.url).href);
  const projects = module.default;
  if (!Array.isArray(projects)) throw new Error("projects/index.ts: the default export must list the projects");
  return projects.map((project: unknown) => {
    if (typeof project !== "object" || project === null || !("title" in project) || typeof project.title !== "string")
      throw new Error("projects/index.ts: each project needs a title");
    return project.title;
  });
}

const videos = (await titles()).map((title) => ({ slug: slugOf(title), title }));
rmSync(out("videos"), { recursive: true, force: true });
mkdirSync(out("videos"), { recursive: true });
for (const { slug } of videos) {
  execFileSync(process.execPath, [cli, "bundle", slug, out(videoZip(slug))], { cwd: root, stdio: "inherit" });
}
const list: VideoList = { videos };
writeFileSync(out(VIDEO_LIST), `${JSON.stringify(list, null, 2)}\n`);
