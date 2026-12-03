// Makes the project zip of each real video of this repository (each project of projects/, in the
// order of the playlist) with `aula bundle projects/<folder>`, into public/videos/, with
// videos/index.json, the list that the page shows (src/videos.ts). It finds the projects with the
// same code as the app (`projectModules`): the order prefix of a folder sorts, and it is not part
// of the name of the zip. Vite copies public/ into the build. `pnpm build` runs it first.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { projectModules } from "@beff/aula-bundle";
import { type VideoList, VIDEO_LIST, videoZip } from "./src/videos.ts";

const root = fileURLToPath(new URL("../..", import.meta.url));
const cli = fileURLToPath(new URL("../aula-cli-src/src/cli.ts", import.meta.url));
const out = (path: string): string => fileURLToPath(new URL(`public/${path}`, import.meta.url));
const projects = new URL("../../projects/", import.meta.url);

/** The files of projects/, as `projectModules` reads them. */
const tree = {
  read: (path: string) => {
    const file = new URL(path, projects);
    return Promise.resolve(existsSync(file) ? readFileSync(file, "utf8") : null);
  },
  list: (folder: string) => {
    const at = new URL(folder === "" ? "." : `${folder}/`, projects);
    const entries = existsSync(at) ? readdirSync(at, { withFileTypes: true }) : [];
    return Promise.resolve(entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name));
  },
};

/** Each project of projects/, in the order of the playlist: its folder, its name, its section and
 * its title. The modules are imported at run time, so this package's types do not cover the
 * chapters. */
async function found(): Promise<{ folder: string; name: string; title: string; section?: string }[]> {
  const listed = await projectModules(tree, "projects");
  if (listed._tag === "Left") throw new Error(listed.left.map((d) => `projects/: ${d.message}`).join("\n"));
  const videos: { folder: string; name: string; title: string; section?: string }[] = [];
  for (const { module, name, section } of listed.right) {
    const imported: { default?: unknown } = await import(new URL(module, projects).href);
    const project = imported.default;
    if (typeof project !== "object" || project === null || !("title" in project) || typeof project.title !== "string")
      throw new Error(`projects/${module}: the default export must be a project with a title`);
    const folder = module.slice(0, -"/index.ts".length);
    videos.push({ folder, name, title: project.title, ...(section === undefined ? {} : { section }) });
  }
  return videos;
}

const videos = await found();
rmSync(out("videos"), { recursive: true, force: true });
mkdirSync(out("videos"), { recursive: true });
for (const { folder, name } of videos) {
  execFileSync(process.execPath, [cli, "bundle", `projects/${folder}`, out(videoZip(name))], {
    cwd: root,
    stdio: "inherit",
  });
}
const list: VideoList = {
  videos: videos.map(({ name, title, section }) => ({ name, title, ...(section === undefined ? {} : { section }) })),
};
writeFileSync(out(VIDEO_LIST), `${JSON.stringify(list, null, 2)}\n`);
