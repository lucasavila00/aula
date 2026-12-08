import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import { NO_PROJECT_MESSAGE, projectModules, PROVIDED_IMPORTS, type WorkspaceBundle } from "@beff/aula-bundle";
import { AULA_VOICE_WEIGHTS, musicPath, pickBed } from "@beff/aula-narration";
import { draftSkipMessage, type Video } from "@beff/aula-project";
import type { FsCapability, LogCapability, MusicFilesCapability, WeightsCapability } from "./capabilities.ts";
import { diskTree } from "./project-zip.ts";
import { pageHtml, site, videoHtml } from "./site.ts";

const PLAYLIST = fileURLToPath(new URL("../../../examples/playlist", import.meta.url));
const WEIGHTS = new Uint8Array([1, 2, 3]);

function capabilities(
  lines: string[],
): Capabilities<FsCapability | LogCapability | MusicFilesCapability | WeightsCapability> {
  return Capabilities.create<FsCapability | LogCapability | MusicFilesCapability | WeightsCapability>({
    fs: { ...fs, existsSync, statSync, readFileSync },
    log: { out: (line) => lines.push(line), write: () => undefined, err: () => undefined },
    weights: () => Promise.resolve(WEIGHTS),
    musicFiles: (files) => Promise.resolve(files.map((f) => new TextEncoder().encode(`stem ${f.path}`))),
  });
}

/** A new temporary folder: `await using` removes it. */
async function temp(): Promise<fs.DisposableTempDir> {
  return fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-site-"));
}

async function write(root: string, files: Record<string, string>): Promise<void> {
  for (const [file, text] of Object.entries(files)) {
    await fs.mkdir(path.dirname(path.join(root, file)), { recursive: true });
    await fs.writeFile(path.join(root, file), text);
  }
}

interface SiteBundleJson extends WorkspaceBundle {
  videos: Video[];
  media: string[];
}

async function bundleJson(out: string): Promise<SiteBundleJson> {
  return JSON.parse(await fs.readFile(path.join(out, "bundle.json"), "utf8"));
}

/** A project module that imports `lib` and puts `twice(1)` in its title. */
const project = (lib: string, title: string): string =>
  `import { defineProject } from "@beff/aula";\nimport { twice } from "${lib}";\nexport default defineProject({ music: false, title: "${title} " + String(twice(1)), chapters: [] });\n`;

const emptyProject = (title: string, draft = false): string =>
  `import { defineProject } from "@beff/aula";\nexport default defineProject({ music: false, title: ${JSON.stringify(title)},${draft ? " draft: true," : ""} chapters: [] });\n`;

const site0 = { folder: PLAYLIST, title: "Playlist videos", base: null };

// It builds the site of examples/playlist (esbuild and the engine): more than the default 5
// seconds on a CI runner.
test(
  "the site of examples/playlist: prebuilt bundle.json, no tree/ or tree.json, drafts omitted",
  { timeout: 60_000 },
  async () => {
    await using outFolder = await temp();
    const out = outFolder.path;
    const lines: string[] = [];
    expect(await site(capabilities(lines), { ...site0, out })).toBe(true);
    const { name, projects, code, map, videos, media } = await bundleJson(out);
    expect(name).toBe("playlist");
    expect(videos).toEqual([
      { name: "start-here", title: "Start Here" },
      { name: "next-steps", title: "Next Steps" },
    ]);
    expect(code).toContain(JSON.stringify(PROVIDED_IMPORTS["@beff/aula"]));
    expect(map).toContain('"tree:01-start-here/index.ts"');
    expect(media).toEqual([]);
    expect(existsSync(path.join(out, "tree"))).toBe(false);
    expect(existsSync(path.join(out, "tree.json"))).toBe(false);
    expect(await fs.readFile(path.join(out, AULA_VOICE_WEIGHTS.path))).toEqual(Buffer.from(WEIGHTS));
    const html = await fs.readFile(path.join(out, "index.html"), "utf8");
    expect(html).toContain("<title>Playlist videos</title>");
    expect(html).toContain(AULA_VOICE_WEIGHTS.path);
    expect(existsSync(path.join(out, "aula-voice.avw"))).toBe(false);
    expect(existsSync(path.join(out, "assets"))).toBe(true);
    expect(existsSync(path.join(out, "videos"))).toBe(false);
    expect(lines).toContain(draftSkipMessage("03-wip"));
    expect(lines.at(-1)).toEqual(expect.stringMatching(/^.+: 2 projects, \d+ files, \d+ kB$/));

    // `projectModules` finds every folder with index.ts; the site drops drafts from the bundle.
    const web = await projectModules(diskTree(capabilities([]), PLAYLIST), "playlist");
    expect(web).toEqual({
      _tag: "Right",
      right: [
        { module: "01-start-here/index.ts", name: "start-here" },
        { module: "02-next-steps/index.ts", name: "next-steps" },
        { module: "03-wip/index.ts", name: "wip" },
      ],
    });
    expect(projects).toEqual([
      { module: "01-start-here/index.ts", name: "start-here" },
      { module: "02-next-steps/index.ts", name: "next-steps" },
    ]);
    expect(map).not.toContain('"tree:03-wip/index.ts"');
  },
);

// It builds the site of examples/playlist two times (esbuild and the engine): more than the
// default 5 seconds on a CI runner.
test(
  "each video of examples/playlist has its page, with its title and Open Graph tags, at the site root",
  { timeout: 60_000 },
  async () => {
    await using outFolder = await temp();
    const out = outFolder.path;
    await site(capabilities([]), { ...site0, out });
    const start = await fs.readFile(path.join(out, "start-here/index.html"), "utf8");
    expect(start).toContain('<base href="../" />');
    expect(start).toContain("<title>Start Here</title>");
    expect(start).toContain('<meta property="og:title" content="Start Here" />');
    expect(start).toContain('<meta property="og:description" content="A dot appears." />');
    const next = await fs.readFile(path.join(out, "next-steps/index.html"), "utf8");
    expect(next).toContain("<title>Next Steps</title>");
    expect(next).toContain('<meta property="og:title" content="Next Steps" />');
    expect(next).toMatch(/<meta property="og:description" content="[^"]+" \/>/);
    // The same app as the root page: the same entry script.
    const script = /<script type="module"[^>]*src="([^"]+)"/;
    expect(next.match(script)?.[1]).toBe((await fs.readFile(path.join(out, "index.html"), "utf8")).match(script)?.[1]);
    expect(existsSync(path.join(out, "wip"))).toBe(false);
    // With a base path, the page's base is the base path.
    await site(capabilities([]), { ...site0, out, base: "/videos/" });
    expect(await fs.readFile(path.join(out, "start-here/index.html"), "utf8")).toContain('<base href="/videos/" />');
  },
);

test("sections, order, nested package overrides, and static media are preserved without shipping raw sources", async () => {
  await using rootFolder = await temp();
  const root = rootFolder.path;
  await using outFolder = await temp();
  const out = outFolder.path;
  await write(root, {
    "videos/node_modules/lib/package.json": JSON.stringify({ name: "lib", main: "main.js" }),
    "videos/node_modules/lib/main.js": "export const twice = (x) => 2 * x;\n",
    "videos/node_modules/lib/unused.js": "export const unused = 1;\n",
    "videos/10-last/index.ts": project("lib", "Last"),
    "videos/02-basics/01-first/index.ts": project("lib", "First"),
    "videos/02-basics/01-first/notes.md": "# Notes\n",
    "videos/02-basics/01-first/.hidden": "x",
    "videos/02-basics/01-first/pictures/fig.png": "png-data",
    "videos/02-basics/02-second/index.ts": project("lib", "Second"),
    "videos/02-basics/node_modules/lib/package.json": JSON.stringify({ name: "lib", main: "main.js" }),
    "videos/02-basics/node_modules/lib/main.js": "export const twice = (x) => 3 * x;\n",
    "videos/01-intro/index.ts": project("lib", "Intro"),
  });
  await site(capabilities([]), { folder: path.join(root, "videos"), out, title: "T", base: "/aula/" });
  const { projects, videos, media } = await bundleJson(out);
  expect(videos).toEqual([
    { name: "intro", title: "Intro 2" },
    { name: "first", title: "First 3", section: "Basics" },
    { name: "second", title: "Second 3", section: "Basics" },
    { name: "last", title: "Last 2" },
  ]);
  expect(projects).toEqual([
    { module: "01-intro/index.ts", name: "intro" },
    { module: "02-basics/01-first/index.ts", name: "first", section: "Basics" },
    { module: "02-basics/02-second/index.ts", name: "second", section: "Basics" },
    { module: "10-last/index.ts", name: "last" },
  ]);
  expect(media).toEqual(["02-basics/01-first/pictures/fig.png"]);
  expect(await fs.readFile(path.join(out, "media/02-basics/01-first/pictures/fig.png"), "utf8")).toBe("png-data");
  expect(existsSync(path.join(out, "media/02-basics/01-first/notes.md"))).toBe(false);
  expect(existsSync(path.join(out, "tree"))).toBe(false);
  expect(existsSync(path.join(out, "tree.json"))).toBe(false);
  expect(await fs.readFile(path.join(out, "index.html"), "utf8")).toContain('<base href="/aula/" />');
});

test("draft: true projects stay out of the site list and the prebuilt bundle", async () => {
  await using rootFolder = await temp();
  const root = rootFolder.path;
  await using outFolder = await temp();
  const out = outFolder.path;
  const lines: string[] = [];
  await write(root, {
    "01-done/index.ts": emptyProject("Done"),
    "02-wip/index.ts": emptyProject("WIP", true),
  });
  await site(capabilities(lines), { folder: root, out, title: "T", base: null });
  expect(lines).toContain(draftSkipMessage("02-wip"));
  const { projects, videos, map } = await bundleJson(out);
  expect(videos).toEqual([{ name: "done", title: "Done" }]);
  expect(projects).toEqual([{ module: "01-done/index.ts", name: "done" }]);
  expect(map).not.toContain('"tree:02-wip/index.ts"');
});

test("only drafts: skip lines and no site files, --include-drafts keeps them", async () => {
  await using rootFolder = await temp();
  const root = rootFolder.path;
  await using outFolder = await temp();
  const out = outFolder.path;
  const lines: string[] = [];
  await write(root, { "01-wip/index.ts": emptyProject("WIP", true) });
  expect(await site(capabilities(lines), { folder: root, out, title: "T", base: null })).toBe(true);
  expect(lines).toEqual([draftSkipMessage("01-wip")]);
  expect(existsSync(path.join(out, "bundle.json"))).toBe(false);
  const kept: string[] = [];
  expect(await site(capabilities(kept), { folder: root, out, title: "T", base: null, includeDrafts: true })).toBe(true);
  expect(kept.some((line) => line.includes("skipping"))).toBe(false);
  expect((await bundleJson(out)).videos).toEqual([{ name: "wip", title: "WIP" }]);
});

test("a second run replaces the files of the first", async () => {
  await using rootFolder = await temp();
  const root = rootFolder.path;
  await using outFolder = await temp();
  const out = outFolder.path;
  await write(root, {
    "a/index.ts": emptyProject("A"),
    "b/index.ts": emptyProject("B"),
    "b/pictures/old.png": "old",
  });
  await site(capabilities([]), { folder: root, out, title: "T", base: null });
  await fs.rm(path.join(root, "b"), { recursive: true });
  await site(capabilities([]), { folder: root, out, title: "T", base: null });
  const parsed = await bundleJson(out);
  expect(parsed.projects).toEqual([{ module: "a/index.ts", name: "a" }]);
  expect(parsed.videos).toEqual([{ name: "a", title: "A" }]);
  expect(parsed.media).toEqual([]);
  expect(existsSync(path.join(out, "media/b/pictures/old.png"))).toBe(false);
  expect(existsSync(path.join(out, "a/index.html"))).toBe(true);
  expect(existsSync(path.join(out, "b"))).toBe(false);
});

test("a second run removes an older weight file name", async () => {
  await using rootFolder = await temp();
  const root = rootFolder.path;
  await using outFolder = await temp();
  const out = outFolder.path;
  await write(root, { "a/index.ts": emptyProject("A") });
  await fs.writeFile(path.join(out, "aula-voice.avw"), "stale");
  await fs.writeFile(path.join(out, "aula-voice-deadbeefcafe.avw"), "stale-hash");
  await site(capabilities([]), { folder: root, out, title: "T", base: null });
  expect(existsSync(path.join(out, "aula-voice.avw"))).toBe(false);
  expect(existsSync(path.join(out, "aula-voice-deadbeefcafe.avw"))).toBe(false);
  expect(await fs.readFile(path.join(out, AULA_VOICE_WEIGHTS.path))).toEqual(Buffer.from(WEIGHTS));
});

test("a folder with no project, a missing folder and an output inside the playlist stop the command", async () => {
  await using rootFolder = await temp();
  const root = rootFolder.path;
  await write(root, { "notes.md": "# Notes\n" });
  await using outFolder = await temp();
  const out = outFolder.path;
  const options = { title: "T", base: null };
  await expect(site(capabilities([]), { ...options, folder: root, out })).rejects.toThrow(NO_PROJECT_MESSAGE);
  await expect(site(capabilities([]), { ...options, folder: path.join(root, "none"), out })).rejects.toThrowError(
    /is not a folder/,
  );
  await expect(site(capabilities([]), { ...options, folder: root, out: path.join(root, "out") })).rejects.toThrowError(
    /hold each other/,
  );
});

test("the title and the base path go into the page, escaped", () => {
  const html = "<html><head>\n<title>x</title></head></html>";
  expect(pageHtml(html, 'A & "B" <c>', "/a/")).toBe(
    '<html><head>\n    <base href="/a/" />\n<title>A &amp; &quot;B&quot; &lt;c&gt;</title></head></html>',
  );
  expect(pageHtml(html, "T", null)).toBe("<html><head>\n<title>T</title></head></html>");
  expect(videoHtml(html, { title: "A & B", description: 'Say "hi" <now>.' }, null)).toBe(
    '<html><head>\n    <base href="../" />\n<title>A &amp; B</title>\n    <meta property="og:title" content="A &amp; B" />\n    <meta property="og:description" content="Say &quot;hi&quot; &lt;now&gt;." /></head></html>',
  );
});

/** A project with the music bed of `seed`. */
const music = (seed: string): string =>
  `import { defineProject } from "@beff/aula";\nexport default defineProject({ music: { seed: ${JSON.stringify(seed)} }, title: "T", chapters: [] });\n`;

test("the site has the stems of the beds of its projects, each one time, and no other stem", async () => {
  await using rootFolder = await temp();
  const root = rootFolder.path;
  await using outFolder = await temp();
  const out = outFolder.path;
  await write(root, {
    "01-a/index.ts": music("video-22"),
    "02-b/index.ts": music("video-23"),
    "03-c/index.ts": emptyProject("No music"),
  });
  expect(await site(capabilities([]), { folder: root, out, title: "Music", base: null })).toBe(true);
  const files = [...new Map([...pickBed("video-22"), ...pickBed("video-23")].map((f) => [f.path, f])).values()];
  const written = await fs.readdir(path.join(out, "music"), { recursive: true, withFileTypes: true });
  expect(
    written
      .filter((e) => e.isFile())
      .map((e) => path.relative(out, path.join(e.parentPath, e.name)))
      .toSorted(),
  ).toEqual(files.map(musicPath).toSorted());
  for (const file of files) {
    expect(await fs.readFile(path.join(out, musicPath(file)), "utf8")).toBe(`stem ${file.path}`);
  }
});

const PROJECT_FONTS = fileURLToPath(new URL("../../../examples/project-fonts", import.meta.url));

test("the site of examples/project-fonts has its four font files in media/", async () => {
  await using outFolder = await temp();
  const out = outFolder.path;
  expect(await site(capabilities([]), { folder: PROJECT_FONTS, out, title: "Fonts", base: null })).toBe(true);
  const fonts = [
    "fonts/NotoSansMono-Regular.ttf",
    "fonts/NotoSerif-Bold.ttf",
    "fonts/NotoSerif-Italic.ttf",
    "fonts/NotoSerif-Regular.ttf",
  ];
  expect((await bundleJson(out)).media).toEqual(fonts);
  for (const file of fonts) {
    expect(await fs.readFile(path.join(out, "media", file))).toEqual(await fs.readFile(path.join(PROJECT_FONTS, file)));
  }
  // The license text is not a font file: it stays out.
  expect(existsSync(path.join(out, "media/fonts/OFL.txt"))).toBe(false);
});

test("the site finds a font file by its first bytes, not by its extension", async () => {
  await using rootFolder = await temp();
  const root = rootFolder.path;
  await using outFolder = await temp();
  const out = outFolder.path;
  await write(root, { "index.ts": emptyProject("Fonts"), "fonts/notes.bin": "not a font" });
  const font = await fs.readFile(path.join(PROJECT_FONTS, "fonts/NotoSerif-Regular.ttf"));
  await fs.writeFile(path.join(root, "fonts/face.bin"), font);
  await site(capabilities([]), { folder: root, out, title: "T", base: null });
  expect((await bundleJson(out)).media).toEqual(["fonts/face.bin"]);
  expect(await fs.readFile(path.join(out, "media/fonts/face.bin"))).toEqual(font);
  expect(existsSync(path.join(out, "media/fonts/notes.bin"))).toBe(false);
});

// A kit ships its files (#922): the site carries the asset files of each package that a project
// imports, at their paths in the bundle (`node_modules/<name>/…`), as `media/` does for the files
// of a project.
test("the site of examples/kit-logo carries the logo and the font of the kit", { timeout: 60_000 }, async () => {
  await using outFolder = await temp();
  const out = outFolder.path;
  const folder = fileURLToPath(new URL("../../../examples/kit-logo", import.meta.url));
  expect(await site(capabilities([]), { folder, out, title: "Kit logo", base: null })).toBe(true);
  const { media } = await bundleJson(out);
  for (const file of ["node_modules/logo-kit/brand/logo.svg", "node_modules/logo-kit/fonts/NotoSansMono-Regular.ttf"]) {
    expect(media).toContain(file);
    expect(await fs.readFile(path.join(out, "media", file))).toEqual(
      await fs.readFile(path.join(folder, "logo-kit", file.slice("node_modules/logo-kit/".length))),
    );
  }
  expect(media).toContain("talk/brand/logo.svg");
});
