import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import { pathsTree, projectModules } from "@beff/aula-bundle";
import type { Video } from "@beff/aula-project";
import type { FsCapability, LogCapability, WeightsCapability } from "./capabilities.ts";
import { diskTree } from "./project-zip.ts";
import { pageHtml, site } from "./site.ts";

const PLAYLIST = fileURLToPath(new URL("../../../examples/playlist", import.meta.url));
const WEIGHTS = new Uint8Array([1, 2, 3]);

function capabilities(lines: string[]): Capabilities<FsCapability | LogCapability | WeightsCapability> {
  return Capabilities.create<FsCapability | LogCapability | WeightsCapability>({
    fs: { ...fs, existsSync, statSync, readFileSync },
    log: { out: (line) => lines.push(line), write: () => undefined, err: () => undefined },
    weights: () => Promise.resolve(WEIGHTS),
  });
}

async function temp(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), "aula-site-"));
}

async function write(root: string, files: Record<string, string>): Promise<void> {
  for (const [file, text] of Object.entries(files)) {
    await fs.mkdir(path.dirname(path.join(root, file)), { recursive: true });
    await fs.writeFile(path.join(root, file), text);
  }
}

interface TreeJson {
  name: string;
  files: string[];
  videos: Video[];
}

async function treeJson(out: string): Promise<TreeJson> {
  return JSON.parse(await fs.readFile(path.join(out, "tree.json"), "utf8"));
}

/** The projects that the page finds in the site's tree: `projectModules` over the paths of
 * `tree.json`, as the page does, reading the files from `out/tree`. */
async function pageProjects(out: string): Promise<unknown> {
  const { name, files } = await treeJson(out);
  const tree = pathsTree(files, async (file) =>
    files.includes(file) ? fs.readFile(path.join(out, "tree", file), "utf8") : null,
  );
  return projectModules(tree, name);
}

/** A project module that imports `lib` and puts `twice(1)` in its title. */
const project = (lib: string, title: string): string =>
  `import { defineProject } from "@beff/aula";\nimport { twice } from "${lib}";\nexport default defineProject({ title: "${title} " + String(twice(1)), chapters: [] });\n`;

const emptyProject = (title: string): string =>
  `import { defineProject } from "@beff/aula";\nexport default defineProject({ title: ${JSON.stringify(title)}, chapters: [] });\n`;

const site0 = { folder: PLAYLIST, title: "Playlist videos", base: null };

test("the site of examples/playlist: the page, the tree with its packages, the same projects as `aula web`", async () => {
  const out = await temp();
  const lines: string[] = [];
  expect(await site(capabilities(lines), { ...site0, out })).toBe(true);
  const { name, files, videos } = await treeJson(out);
  expect(name).toBe("playlist");
  expect(videos).toEqual([
    { name: "start-here", title: "Start Here" },
    { name: "next-steps", title: "Next Steps" },
  ]);
  expect(files.filter((file) => !file.startsWith("node_modules/"))).toEqual([
    "01-start-here/a-dot-appears.ts",
    "01-start-here/index.ts",
    "02-next-steps/a-dot-moves.ts",
    "02-next-steps/index.ts",
  ]);
  expect(files).toContain("node_modules/example-kit/package.json");
  expect(files).toEqual(files.toSorted());
  for (const file of files) expect(existsSync(path.join(out, "tree", file))).toBe(true);
  expect(await fs.readFile(path.join(out, "aula-voice.avw"))).toEqual(Buffer.from(WEIGHTS));
  expect(await fs.readFile(path.join(out, "index.html"), "utf8")).toContain("<title>Playlist videos</title>");
  expect(existsSync(path.join(out, "assets"))).toBe(true);
  expect(existsSync(path.join(out, "videos"))).toBe(false);
  expect(lines).toEqual([expect.stringMatching(/^.+: 2 projects, \d+ files, \d+ kB$/)]);

  // `aula web` lists the folder from the disk with `projectModules`: the site lists the same.
  const web = await projectModules(diskTree(capabilities([]), PLAYLIST), "playlist");
  expect(web).toEqual({
    _tag: "Right",
    right: [
      { module: "01-start-here/index.ts", name: "start-here" },
      { module: "02-next-steps/index.ts", name: "next-steps" },
    ],
  });
  expect(await pageProjects(out)).toEqual(web);
  await fs.rm(out, { recursive: true });
});

test("sections and order come from the layout; a package is shared, and a project with its own version of it keeps it", async () => {
  const root = await temp();
  const out = await temp();
  await write(root, {
    "videos/node_modules/lib/package.json": JSON.stringify({ name: "lib", main: "main.js" }),
    "videos/node_modules/lib/main.js": "export const twice = (x) => 2 * x;\n",
    "videos/node_modules/lib/unused.js": "export const unused = 1;\n",
    "videos/10-last/index.ts": project("lib", "Last"),
    "videos/02-basics/01-first/index.ts": project("lib", "First"),
    "videos/02-basics/01-first/notes.md": "# Notes\n",
    "videos/02-basics/01-first/.hidden": "x",
    "videos/02-basics/02-second/index.ts": project("lib", "Second"),
    "videos/02-basics/node_modules/lib/package.json": JSON.stringify({ name: "lib", main: "main.js" }),
    "videos/02-basics/node_modules/lib/main.js": "export const twice = (x) => 3 * x;\n",
    "videos/01-intro/index.ts": project("lib", "Intro"),
  });
  await site(capabilities([]), { folder: path.join(root, "videos"), out, title: "T", base: "/aula/" });
  const { files, videos } = await treeJson(out);
  expect(files.filter((file) => !file.endsWith("/index.ts"))).toEqual([
    "02-basics/01-first/node_modules/lib/main.js",
    "02-basics/01-first/node_modules/lib/package.json",
    "02-basics/01-first/notes.md",
    "02-basics/02-second/node_modules/lib/main.js",
    "02-basics/02-second/node_modules/lib/package.json",
    "node_modules/lib/main.js",
    "node_modules/lib/package.json",
  ]);
  expect(videos).toEqual([
    { name: "intro", title: "Intro 2" },
    { name: "first", title: "First 3", section: "Basics" },
    { name: "second", title: "Second 3", section: "Basics" },
    { name: "last", title: "Last 2" },
  ]);
  expect(await pageProjects(out)).toEqual({
    _tag: "Right",
    right: [
      { module: "01-intro/index.ts", name: "intro" },
      { module: "02-basics/01-first/index.ts", name: "first", section: "Basics" },
      { module: "02-basics/02-second/index.ts", name: "second", section: "Basics" },
      { module: "10-last/index.ts", name: "last" },
    ],
  });
  expect(await fs.readFile(path.join(out, "index.html"), "utf8")).toContain('<base href="/aula/" />');
  await fs.rm(root, { recursive: true });
  await fs.rm(out, { recursive: true });
});

test("a second run replaces the files of the first", async () => {
  const root = await temp();
  const out = await temp();
  await write(root, { "a/index.ts": emptyProject("A"), "b/index.ts": emptyProject("B") });
  await site(capabilities([]), { folder: root, out, title: "T", base: null });
  await fs.rm(path.join(root, "b"), { recursive: true });
  await site(capabilities([]), { folder: root, out, title: "T", base: null });
  expect((await treeJson(out)).files).toEqual(["a/index.ts"]);
  expect((await treeJson(out)).videos).toEqual([{ name: "a", title: "A" }]);
  expect(existsSync(path.join(out, "tree/b"))).toBe(false);
  await fs.rm(root, { recursive: true });
  await fs.rm(out, { recursive: true });
});

test("a folder with no project, a missing folder and an output inside the playlist stop the command", async () => {
  const root = await temp();
  await write(root, { "notes.md": "# Notes\n" });
  const out = await temp();
  const options = { title: "T", base: null };
  await expect(site(capabilities([]), { ...options, folder: root, out })).rejects.toThrowError(/no project in/);
  await expect(site(capabilities([]), { ...options, folder: path.join(root, "none"), out })).rejects.toThrowError(
    /is not a folder/,
  );
  await expect(site(capabilities([]), { ...options, folder: root, out: path.join(root, "out") })).rejects.toThrowError(
    /hold each other/,
  );
  await fs.rm(root, { recursive: true });
  await fs.rm(out, { recursive: true });
});

test("the title and the base path go into the page, escaped", () => {
  const html = "<html><head>\n<title>x</title></head></html>";
  expect(pageHtml(html, 'A & "B" <c>', "/a/")).toBe(
    '<html><head>\n    <base href="/a/" />\n<title>A &amp; &quot;B&quot; &lt;c&gt;</title></head></html>',
  );
  expect(pageHtml(html, "T", null)).toBe("<html><head>\n<title>T</title></head></html>");
});
