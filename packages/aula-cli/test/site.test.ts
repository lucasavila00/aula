import type { LogCapability } from "aula-engine/capability";
import { spawnSync } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { Window } from "happy-dom";
import { afterAll, expect, test } from "vitest";

import { PROVIDED_IMPORTS } from "aula-project";
import {
  AULA_VOICE_HOST,
  AULA_VOICE_HOST_ES,
  AULA_VOICE_HOST_PT,
  AULA_VOICE_WEIGHTS,
  HOSTS_ID,
  PHONON_HOST,
  SITE_ASSETS,
  VOICES } from "aula-voice";
import { type AssetsCapability, assetPath, type LaziesCapability, TAGGER_HOSTS } from "aula-engine";
import { MUSIC_HOST, pickBed } from "aula-music";
import { type SiteBundle, type SiteBundleJson, type Video, uiStrings, contentType, VIDEO_PAGE_MARK } from "aula-site";
import { sourceMaps, texts } from "aula-video";
import { inputsOf, loadEntry } from "aula-project/node";
import type { FsCapability } from "aula-voice/node";
import { ASSET_EXTENSIONS, estimateNarration, faviconHref, g2p, type Host, narrationScript, type TexCapability } from "aula-engine";
import { resolveChapters, recommendedVoice, renderChapter, resolveVideos, voices, videoRun } from "@beff/aula";
import type { HostedFilesCapability, SourceMapsCapability } from "../src/capabilities.ts";

import { lineLog, testFs } from "./fixtures/capabilities.ts";
import { withThumbnails } from "./fixtures/thumbnail-module.ts";
import { host } from "../src/video.ts";
import { inside, pageHtml, pageInLanguage, site, videoHtml, within } from "../src/site.ts";
import { nodeEngine } from "@beff/aula/node";

/** The root bag of a test. */
const tested = await nodeEngine();

/** The line of `aula check` for the draft `wip` that it skips. */
const WIP_SKIPPED = "skipping wip because it is a draft (pass --include-drafts to check it)";

/** The engine of the tests. */
const engine = await g2p(await nodeEngine());

const FIXTURES = fileURLToPath(new URL("../../../fixtures", import.meta.url));
const SERIES = path.join(FIXTURES, "series");
type SiteCapabilities =
  | AssetsCapability
  | LaziesCapability
  | TexCapability
  | FsCapability
  | HostedFilesCapability
  | LogCapability
  | SourceMapsCapability;

/** The sorted keys of the bundle `right`, with `description` whether the root gives one or not. */
const withDescription = (right: SiteBundle): string[] =>
  [...new Set([...Object.keys(right), "description"])].toSorted();

/** The capabilities of a site: the files, the lines it prints in `lines`, and hosted files whose
 * bytes are their own path (the asset cache is not used). */
function capabilities(lines: string[], errLines?: string[] | null | undefined): Capabilities<SiteCapabilities> {
  return Capabilities.create<SiteCapabilities>({
    ...tested,
    fs: testFs,
    hostedFiles: (files) => Promise.resolve(files.map((file) => new TextEncoder().encode(file.path))),
    log: lineLog(lines, errLines),
    sourceMaps: sourceMaps() });
}

/** The videos of a site bundle, in the order of its series. */
const videosOf = (bundle: SiteBundle): Video[] => bundle.series.flatMap((series) => series.videos);

/** The href of the alternate link of the page `page` in `folder`: the Markdown of its video. */
async function alternateOf(folder: string, page: string): Promise<string> {
  const html = await fs.readFile(path.join(folder, page), "utf8");
  const href = /<link rel="alternate" type="text\/markdown" href="([^"]+)"/.exec(html)?.[1];
  if (href == null) throw new Error(`the page ${page} has no alternate link`);
  return href;
}

/** The hosts of the page `html`: the JSON of its element `HOSTS_ID`. */
function hostsOf(html: string): unknown {
  const element = new RegExp(`<script id="${HOSTS_ID}"[^>]*>([^<]*)</script>`).exec(html);
  return JSON.parse(element?.[1] ?? "null");
}

/** The files of `out` whose name ends with `.avw`. */
async function weightFiles(out: string): Promise<string[]> {
  return (await fs.readdir(out, { recursive: true })).filter((name) => name.endsWith(".avw"));
}

/** A new temporary folder: `await using` removes it. */
async function temp(): Promise<fs.DisposableTempDir> {
  return fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-site-"));
}

/** The `aula.json` of a root whose entry is `index.ts`, and its theme module, with the `bundle`
 * field `bundle` and the `warningsAreErrors` field `warningsAreErrors`. */
const aulaJson = (bundle: unknown, warningsAreErrors?: boolean | null | undefined): Record<string, string> => ({
  "aula.json": JSON.stringify({ entry: "./index.ts", theme: "./theme.ts", language: "en", bundle, warningsAreErrors }),
  "theme.ts": "export default {};\n" });

/** The `aula.json` of a root whose entry is `index.ts`, and its theme module. */
const ROOT_FILES = aulaJson(undefined);

/** Writes `files` in `root`, with the thumbnail module of each video that imports one. */
async function write(root: string, files: Record<string, string>): Promise<void> {
  for (const [file, text] of Object.entries(withThumbnails(files))) {
    await fs.mkdir(path.dirname(path.join(root, file)), { recursive: true });
    await fs.writeFile(path.join(root, file), text);
  }
}

/** The name of the site bundle of the site in `out`: `bundle-<id>.json`, the one such file at its
 * root (#1314). */
async function bundleFile(out: string): Promise<string> {
  const names = (await fs.readdir(out)).filter((name) => /^bundle-[0-9a-f]+\.json$/.test(name));
  const [name] = names;
  if (name == null || names.length !== 1) {
    throw new Error(`the site in ${out} has no single bundle-<id>.json: ${names.join(", ")}`);
  }
  return name;
}

/** The build id the entry script of the page `html` names: the folder of `assets/<id>/index.js`
 * (#504), from which the entry script names the site bundle (`bundle-<id>.json`, #1314). */
function entryId(html: string): string {
  const src = /<script type="module"[^>]*src="[^"]*assets\/([^/]+)\/index\.js"/.exec(html)?.[1];
  if (src == null) throw new Error("the page has no entry chunk under assets/<id>/");
  return src;
}

/** The workspace of the site in `out`: the `Right` of its site bundle, which a site always has. */
async function bundleJson(out: string): Promise<SiteBundle> {
  const file = await bundleFile(out);
  const json: SiteBundleJson = JSON.parse(await fs.readFile(path.join(out, file), "utf8"));
  if (json._tag === "Left") throw new Error("the site's bundle has diagnostics");
  return json.right;
}

/** A project module that imports `lib` and puts `twice(1)` in its title, as the written word of a pronounce. */
const project = (id: string, lib: string, title: string): string =>
  `import { AulaVideo, m, pronounce, say } from "@beff/aula";\nimport { twice } from "${lib}";\nexport default AulaVideo({ thumbnail: () => import("./thumbnail.ts"), id: "${id}", music: false, title: say\`${title} \${pronounce(String(twice(1)), { say: String(twice(1)) })}\`, chapters: [] });\n`;

const emptyProject = (id: string, title: string, draft: boolean): string =>
  `import { AulaVideo, m, say } from "@beff/aula";\nexport default AulaVideo({ thumbnail: () => import("./thumbnail.ts"), id: ${JSON.stringify(id)}, music: false, title: say\`${title}\`,${draft ? " draft: true," : ""} chapters: [] });\n`;

/** A project with the music bed of `seed`, in the track `major-125`. */
const music = (id: string, seed: string): string =>
  `import { AulaVideo, m, say } from "@beff/aula";\nexport default AulaVideo({ thumbnail: () => import("./thumbnail.ts"), id: ${JSON.stringify(id)}, music: { seed: ${JSON.stringify(seed)} }, theme: { music: { track: "major-125" } }, title: say\`T\`, chapters: [] });\n`;

/** A one-chapter, one-paragraph project in the folder `folder` (`""` or `"01-x/"`): its module,
 * with no theme, or with `page.article: false` when `article` is given as false (and
 * `page.slides: false` when `slides` is given as false), and its chapter module. */
const chapterProject = (
  id: string,
  article: boolean | null | undefined,
  slides: boolean | null | undefined,
  folder: string,
): Record<string, string> => ({
  [`${folder}chapter.ts`]: [
    'import { AulaChapter, m, paragraph, say, show } from "@beff/aula";',
    "export default AulaChapter({",
    '  id: "one", heading: say`One`, metaphor: "a square", camera: "off",',
    "  timeline: () => [paragraph({}, {}), say`A square appears.`, show`a square``25%`((s) => s.play(m.FadeIn(m.Square())))],",
    "});",
    "",
  ].join("\n"),
  [`${folder}index.ts`]: [
    'import { AulaVideo, say } from "@beff/aula";',
    `export default AulaVideo({ thumbnail: () => import("./thumbnail.ts"), id: "${id}", music: false, title: say\`Solo\`,${
      article == null && slides == null
        ? ""
        : ` theme: { page: {${article == null ? "" : ` article: ${String(article)},`}${slides == null ? "" : ` slides: ${String(slides)},`} } },`
    } chapters: [() => import("./chapter.ts")] });`,
    "",
  ].join("\n") });

/** A series module with the title `title` of the `index.ts` of each folder of `folders`, in order. */
const seriesModule = (id: string, title: string, folders: readonly string[], more: string): string =>
  [
    'import { AulaSeries } from "@beff/aula";',
    ...folders.map((folder, i) => `import v${String(i)} from "./${folder}/index.ts";`),
    `export default AulaSeries({ id: ${JSON.stringify(id)}, title: ${JSON.stringify(title)},${more} videos: [${folders.map((_, i) => `v${String(i)}`).join(", ")}] });`,
    "",
  ].join("\n");

const site0 = { folder: SERIES, base: null };

/** The site of fixtures/series with no base path, built one time for the two tests that read
 * it: its folder, the lines it printed, and the result of `site`. The tests do not change it. */
let seriesSite: Promise<{ out: string; lines: string[]; ok: boolean }> | undefined | null;
const seriesFolder = await temp();
afterAll(async () => {
  await seriesFolder[Symbol.asyncDispose]();
});
/** Builds the site of fixtures/series and gives its folder, lines and result. */
async function buildSeriesSite(): Promise<{ out: string; lines: string[]; ok: boolean }> {
  const out = seriesFolder.path;
  const lines: string[] = [];
  const ok = await site(capabilities(lines), { ...site0, out });
  return { out, lines, ok };
}
function builtSeries(): Promise<{ out: string; lines: string[]; ok: boolean }> {
  seriesSite ??= buildSeriesSite();
  return seriesSite;
}

// It builds the site of fixtures/series (esbuild and the engine): more than the default 5
// seconds on a CI runner.
test(
  "the site of fixtures/series: prebuilt site bundle, no tree/ or tree.json, drafts omitted",
  { timeout: 60_000 },
  async () => {
    await using run = await videoRun(await nodeEngine());
    const { out, lines, ok } = await builtSeries();
    expect(ok).toBe(true);
    const { name, code, root, title, description, series, media } = await bundleJson(out);
    expect(name).toBe("series");
    // A root series is a site of one series, with no series page.
    expect({ root, title, description }).toEqual({
      root: "series",
      title: "Series",
      description: "A series of two videos and a draft." });
    // The theme of next-steps turns its article off: its player has no view switch.
    expect(series).toEqual([
      {
        id: "series",
        title: "Series",
        description: "A series of two videos and a draft.",
        videos: [
          {
            id: "start-here",
            title: "Start Here",
            description: "A dot appears.",
            chapters: 1,
            views: ["video", "article", "slides"] },
          {
            id: "next-steps",
            title: "Next Steps",
            description: expect.any(String),
            chapters: expect.any(Number),
            views: ["video", "slides"] },
        ] },
    ]);
    expect(existsSync(path.join(out, "series"))).toBe(false);
    // The code is files in code/: each imports the provided packages of this build, and the entry
    // file maps to the files of the tree.
    expect(code).toMatch(/^code\//);
    const entry = await fs.readFile(path.join(out, code), "utf8");
    expect(entry).not.toContain(PROVIDED_IMPORTS["@beff/aula"]);
    expect(entry).toMatch(/from "(\.\.\/)+assets\/[^/]+\/aula\.js"/);
    const map = await fs.readFile(path.join(out, `${code}.map`), "utf8");
    expect(map).toContain('"tree:01-start-here/index.ts"');
    // A chapter is a lazy part: a file of its own, not in the entry file.
    expect(map).not.toContain('"tree:01-start-here/a-dot-appears.ts"');
    expect(media).toEqual([]);
    expect(existsSync(path.join(out, "tree"))).toBe(false);
    expect(existsSync(path.join(out, "tree.json"))).toBe(false);
    // The page loads the weight file from its host: the site has no copy.
    expect(await weightFiles(out)).toEqual([]);
    const html = await fs.readFile(path.join(out, "index.html"), "utf8");
    expect(html).toContain("<title>Series</title>");
    expect(hostsOf(html)).toEqual({
      voice: AULA_VOICE_HOST,
      voicePt: AULA_VOICE_HOST_PT,
      voiceEs: AULA_VOICE_HOST_ES,
      music: MUSIC_HOST,
      phonon: PHONON_HOST,
      language: "en" });
    expect(existsSync(path.join(out, SITE_ASSETS))).toBe(false);
    expect(existsSync(path.join(out, "assets"))).toBe(true);
    expect(existsSync(path.join(out, "videos"))).toBe(false);
    // The site bundle at the build's name (#1314): `bundle-<id>.json`, `<id>` the folder of the
    // entry chunk the page names, and no bundle at the fixed name.
    expect(await bundleFile(out)).toBe(`bundle-${entryId(html)}.json`);
    expect(existsSync(path.join(out, "bundle.json"))).toBe(false);
    expect(lines).toContain(WIP_SKIPPED);
    expect(lines.at(-1)).toEqual(expect.stringMatching(/^.+: 2 videos, \d+ files, \d+ kB$/));
  },
);

test("every page of the site has aula's mark as its favicon, derived from its one source (#1532)", async () => {
  await using run = await videoRun(await nodeEngine());
  const { out } = await builtSeries();
  const source = await fs.readFile(fileURLToPath(import.meta.resolve("aula-engine/mark.svg")), "utf8");
  const icon = /<link rel="icon" type="image\/svg\+xml" href="([^"]+)"/;
  const pages = ["index.html", "start-here/index.html", "next-steps/index.html"];
  const hrefs = await Promise.all(
    pages.map(async (page) => [page, icon.exec(await fs.readFile(path.join(out, page), "utf8"))?.[1]]),
  );
  expect(hrefs).toEqual(pages.map((page) => [page, faviconHref(source)]));
  expect(decodeURIComponent(faviconHref(source).slice("data:image/svg+xml,".length))).toBe(source.trim());
});

// It builds the site of fixtures/series with a base path (esbuild and the engine): more than the
// default 5 seconds on a CI runner.
test(
  "each video of fixtures/series has its page, with its title and Open Graph tags, at the site root",
  { timeout: 60_000 },
  async () => {
    await using run = await videoRun(await nodeEngine());
    const { out } = await builtSeries();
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
    await using baseFolder = await temp();
    await site(capabilities([]), { ...site0, out: baseFolder.path, base: "/videos/" });
    expect(await fs.readFile(path.join(baseFolder.path, "start-here/index.html"), "utf8")).toContain(
      '<base href="/videos/" />',
    );
  },
);

// The article of a video (#1261, #1281, #1283): the same app page at `<video>/article/`, with the
// title of the article and its base at the site root, written for each video whose theme leaves
// `page.article` on. It has no data file: the app reads the loaded video, as the player does.
test(
  "each video of fixtures/series has its article page, but the one whose theme turns it off; no video has an article.json",
  { timeout: 60_000 },
  async () => {
    await using run = await videoRun(await nodeEngine());
    const { out } = await builtSeries();
    const html = await fs.readFile(path.join(out, "start-here/article/index.html"), "utf8");
    const template = new Window().document.createElement("template");
    template.innerHTML = html;
    const page = template.content;
    expect(page.querySelector("title")?.textContent).toBe("Start Here · Article");
    expect(page.querySelector('meta[property="og:title"]')?.getAttribute("content")).toBe("Start Here · Article");
    // Its base is the site root, and it is the app: the same entry script as the root page.
    expect(page.querySelector("base")?.getAttribute("href")).toBe("../../");
    const script = /<script type="module"[^>]*src="([^"]+)"/;
    expect(html.match(script)?.[1]).toBe((await fs.readFile(path.join(out, "index.html"), "utf8")).match(script)?.[1]);
    // No article.json for any video (#1283): its text is in the loaded video and in `index.md`.
    expect(existsSync(path.join(out, "start-here/article.json"))).toBe(false);
    expect(existsSync(path.join(out, "next-steps/article"))).toBe(false);
    expect(existsSync(path.join(out, "next-steps/article.json"))).toBe(false);
    // With a base path, the base of the article is the base path.
    await using baseFolder = await temp();
    await site(capabilities([]), { ...site0, out: baseFolder.path, base: "/videos/" });
    expect(await fs.readFile(path.join(baseFolder.path, "start-here/article/index.html"), "utf8")).toContain(
      '<base href="/videos/" />',
    );
  },
);

// The Markdown of a video (#1263): `<video>/index.md` beside its article, `llms.txt` at the root
// listing the videos that have one, and the alternate link in the head of each page of such a
// video. The video whose theme turns its article off (next-steps) has none of them.
test(
  "each video of fixtures/series with its article has its index.md, the alternate link and a row in llms.txt; the one without has none",
  { timeout: 60_000 },
  async () => {
    await using run = await videoRun(await nodeEngine());
    const { out } = await builtSeries();
    expect(await fs.readFile(path.join(out, "start-here/index.md"), "utf8")).toBe(
      "# Start Here\n\n## 1. A dot appears\n\nA dot appears.\n",
    );
    expect(existsSync(path.join(out, "next-steps/index.md"))).toBe(false);
    expect(await fs.readFile(path.join(out, "llms.txt"), "utf8")).toBe(
      "# Series\n\n- [Start Here](start-here/index.md)\n",
    );
    // The alternate link of each page, resolved against the URL of that page, is the Markdown
    // file of its video, which the site wrote.
    for (const [page, at] of [
      ["start-here/index.html", "https://host.example/start-here/"],
      ["start-here/article/index.html", "https://host.example/start-here/article/"],
    ] as const) {
      const resolved = new URL(await alternateOf(out, page), at);
      expect(resolved.pathname).toBe("/start-here/index.md");
      expect(existsSync(path.join(out, ...resolved.pathname.split("/").filter((part) => part !== "")))).toBe(true);
    }
    // With a base path, the alternate link is absolute from it, on the player and the article.
    await using baseFolder = await temp();
    await site(capabilities([]), { ...site0, out: baseFolder.path, base: "/videos/" });
    for (const page of ["start-here/index.html", "start-here/article/index.html"]) {
      const resolved = new URL(
        await alternateOf(baseFolder.path, page),
        `https://host.example/videos/${page.replace(/index\.html$/, "")}`,
      );
      expect(resolved.pathname).toBe("/videos/start-here/index.md");
    }
    expect(existsSync(path.join(baseFolder.path, "start-here/index.md"))).toBe(true);
    expect(await fs.readFile(path.join(out, "next-steps/index.html"), "utf8")).not.toContain('rel="alternate"');
    expect(contentType("start-here/index.md")).toBe("text/markdown; charset=utf-8");
    expect(contentType("llms.txt")).toBe("text/plain; charset=utf-8");
  },
);

// The stills of the article (#1265) and the slides (#1262): the app draws and paints them in
// the browser, live, so no picture file is anywhere in the site; the slides page is the same
// app page at `<video>/slides/`, with the title of the slides view.
test(
  "the stills of a video: the site writes no picture file, as the app paints them; its slides page is written",
  { timeout: 60_000 },
  async () => {
    await using run = await videoRun(await nodeEngine());
    await using rootFolder = await temp();
    const root = rootFolder.path;
    await write(root, { ...ROOT_FILES, ...chapterProject("solo", undefined, undefined, "") });
    await using outFolder = await temp();
    const out = outFolder.path;
    expect(await site(capabilities([]), { folder: root, out, base: null })).toBe(true);
    expect(existsSync(path.join(out, "solo", "article", "index.html"))).toBe(true);
    const pictures = (await fs.readdir(out, { recursive: true })).filter((file) => file.endsWith(".png"));
    expect(pictures).toEqual([]);
    const slidesHtml = await fs.readFile(path.join(out, "solo", "slides", "index.html"), "utf8");
    expect(slidesHtml).toContain("<title>Solo · Slides</title>");
    expect(videosOf(await bundleJson(out))).toEqual([
      {
        id: "solo",
        title: "Solo",
        description: "A square appears.",
        chapters: 1,
        views: ["video", "article", "slides"] },
    ]);
  },
);

// With `page.article: false` there is no article, and so no stills either (#1265); the slides
// stay. With `page.slides: false` there is no slides page (#1262): its URL is the host's 404.
test("page.article: false gives neither an article nor stills, but its slides stay", { timeout: 60_000 }, async () => {
  await using run = await videoRun(await nodeEngine());
  await using rootFolder = await temp();
  const root = rootFolder.path;
  await write(root, { ...ROOT_FILES, ...chapterProject("solo", false, undefined, "") });
  await using outFolder = await temp();
  const out = outFolder.path;
  expect(await site(capabilities([]), { folder: root, out, base: null })).toBe(true);
  expect(existsSync(path.join(out, "solo", "article"))).toBe(false);
  expect(existsSync(path.join(out, "solo", "slides", "index.html"))).toBe(true);
});

test(
  "page.slides: false gives no slides page and no Slides view; a rerun removes an older slides page",
  { timeout: 60_000 },
  async () => {
    await using run = await videoRun(await nodeEngine());
    await using rootFolder = await temp();
    const root = rootFolder.path;
    await write(root, { ...ROOT_FILES, ...chapterProject("solo", undefined, undefined, "") });
    await using outFolder = await temp();
    const out = outFolder.path;
    expect(await site(capabilities([]), { folder: root, out, base: null })).toBe(true);
    expect(existsSync(path.join(out, "solo", "slides", "index.html"))).toBe(true);
    await write(root, { ...ROOT_FILES, ...chapterProject("solo", undefined, false, "") });
    expect(await site(capabilities([]), { folder: root, out, base: null })).toBe(true);
    expect(existsSync(path.join(out, "solo", "slides"))).toBe(false);
    expect(existsSync(path.join(out, "solo", "article", "index.html"))).toBe(true);
    expect(videosOf(await bundleJson(out))).toEqual([
      { id: "solo", title: "Solo", description: "A square appears.", chapters: 1, views: ["video", "article"] },
    ]);
  },
);

// The files that `aula site` in fixtures writes, which a static host serves (ADR 04). A path that is
// not a file of the site is 404 by the rule of the host: aula's part is the set of files. web.test.ts
// checks the same site on `aula web`.
test(
  "the site of fixtures: the list page, a page for each video, the site bundle, only the listed media files, and no other file",
  { timeout: 60_000 },
  async () => {
    await using run = await videoRun(await nodeEngine());
    await using outFolder = await temp();
    const out = outFolder.path;
    expect(await site(capabilities([]), { folder: FIXTURES, out, base: null })).toBe(true);
    // The list page: the site's title, and the splash with its inline style, so neither waits for a file.
    const index = await fs.readFile(path.join(out, "index.html"), "utf8");
    expect(index).toContain("<title>Aula fixtures</title>");
    expect(index).toContain('id="splash"');
    expect(index).toMatch(/<style>[^<]*#splash\{/);
    // The page of a video of a series of the library.
    const start = await fs.readFile(path.join(out, "start-here/index.html"), "utf8");
    expect(start).toContain("<title>Start Here</title>");
    expect(start).toContain('<meta property="og:title" content="Start Here" />');
    expect(start).toContain('<meta property="og:description" content="A dot appears." />');
    expect(start).toContain('<base href="../" />');
    // No article.json, also of a video whose chapters make formulas (#1283).
    expect(existsSync(path.join(out, "equity-formula/article.json"))).toBe(false);
    const bundle = await bundleJson(out);
    const { name, root, title, code, series, media } = bundle;
    expect({ name, root, title }).toEqual({ name: "fixtures", root: "library", title: "Aula fixtures" });
    expect((await fs.readFile(path.join(out, code), "utf8")).length).toBeGreaterThan(0);
    expect(series.find((one) => one.id === "series")?.videos).toContainEqual({
      id: "start-here",
      title: "Start Here",
      description: "A dot appears.",
      chapters: 1,
      views: ["video", "article", "slides"] });
    // The page of each series of the library (#1642), with the title of the series.
    expect(series.map((one) => one.id)).toEqual(["basics", "short", "layouts", "text-and-voice", "series", "kit-logo"]);
    for (const one of series) {
      const page = await fs.readFile(path.join(out, one.id, "index.html"), "utf8");
      expect(page).toContain(`<title>${one.title}</title>`);
      expect(page).toContain('<base href="../" />');
    }
    const videos = videosOf(bundle);
    // A draft is not in the site.
    expect(videos.map((video) => video.id)).not.toContain("wip");
    expect(existsSync(path.join(out, "wip"))).toBe(false);
    // The clip of an embed item, and a file of a package's kit (#922).
    expect(media).toContain("embed-clip/clips/demo.mp4");
    // The kit is linked from fixtures/node_modules to kit-logo/logo-kit: its files have their real
    // paths, one time each, in a sorted list (#1072).
    expect(media).toContain("kit-logo/logo-kit/brand/logo.svg");
    expect(media.filter((file) => file.startsWith("node_modules/logo-kit/"))).toEqual([]);
    expect(media).toEqual([...new Set(media)].toSorted());
    // media/ has the listed files and no other file: no source, no file of .git.
    const written = (await fs.readdir(path.join(out, "media"), { recursive: true }))
      .filter((file) => statSync(path.join(out, "media", file)).isFile())
      .map((file) => file.split(path.sep).join("/"));
    expect(written.toSorted()).toEqual(media.toSorted());
    // No file at a name that is not a video, a missing asset or a missing file.
    const missing = ["nothing/index.html", "nothing", "x.png", "assets/00000000/index.js", "isolation.jsx", "a/b/c"];
    expect(missing.filter((file) => existsSync(path.join(out, file)))).toEqual([]);
  },
);

/** A library module with the title `title` of the series of `series`: each a module (`./<folder>/index.ts`) or,
 * as `[id, title, folders]`, an inline series of the videos of `folders`. */
const library = (
  id: string,
  title: string,
  series: readonly (string | readonly [string, string, readonly string[]])[],
): string => {
  const imports: string[] = ['import { AulaLibrary, AulaSeries } from "@beff/aula";'];
  const items = series.map((one, i) => {
    if (typeof one === "string") {
      imports.push(`import s${String(i)} from "./${one}/index.ts";`);
      return `s${String(i)}`;
    }
    const [seriesId, seriesTitle, folders] = one;
    const names = folders.map((folder, j) => {
      imports.push(`import v${String(i)}_${String(j)} from "./${folder}/index.ts";`);
      return `v${String(i)}_${String(j)}`;
    });
    return `AulaSeries({ id: ${JSON.stringify(seriesId)}, title: ${JSON.stringify(seriesTitle)}, videos: [${names.join(", ")}] })`;
  });
  return [
    ...imports,
    `export default AulaLibrary({ id: ${JSON.stringify(id)}, title: ${JSON.stringify(title)}, series: [${items.join(", ")}] });`,
    "",
  ].join("\n");
};

/** Whether the page `html` has the mark of a page that plays a video on its root element. */
const playsVideo = (html: string): boolean => new RegExp(`<html[^>]*\\s${VIDEO_PAGE_MARK}[\\s>]`).test(html);

test("a library: the order of the code, a series page for each series, nested package overrides, and the imported files without raw sources", async () => {
  await using run = await videoRun(await nodeEngine());
  await using rootFolder = await temp();
  const root = rootFolder.path;
  await using outFolder = await temp();
  const out = outFolder.path;
  await write(root, {
    // The order of the code: 10-last first. 99-unlisted has index.ts, but no series imports it.
    "videos/aula.json": JSON.stringify({ entry: "./index.ts", theme: "./theme.ts", language: "en" }),
    "videos/theme.ts": "export default {};\n",
    "videos/index.ts": library("videos", "My videos", [
      ["opening", "Opening", ["10-last"]],
      "02-basics",
      ["closing", "Closing", ["01-intro"]],
    ]),
    "videos/node_modules/lib/package.json": JSON.stringify({ name: "lib", main: "main.js" }),
    "videos/node_modules/lib/main.js": "export const twice = (x) => 2 * x;\n",
    "videos/node_modules/lib/unused.js": "export const unused = 1;\n",
    "videos/10-last/index.ts": project("last", "lib", "Last"),
    "videos/02-basics/index.ts": seriesModule("basics", "Basics", ["01-first", "deeper/02-second"], ""),
    "videos/02-basics/01-first/index.ts": `import fig from "./pictures/fig.png";\nexport const picture = fig;\n${project("first", "lib", "First")}`,
    "videos/02-basics/01-first/notes.md": "# Notes\n",
    "videos/02-basics/01-first/.hidden": "x",
    "videos/02-basics/01-first/pictures/fig.png": "png-data",
    "videos/02-basics/01-first/pictures/unused.png": "png-data",
    "videos/02-basics/deeper/02-second/index.ts": project("second", "lib", "Second"),
    "videos/02-basics/node_modules/lib/package.json": JSON.stringify({ name: "lib", main: "main.js" }),
    "videos/02-basics/node_modules/lib/main.js": "export const twice = (x) => 3 * x;\n",
    "videos/01-intro/index.ts": project("intro", "lib", "Intro"),
    "videos/99-unlisted/index.ts": emptyProject("unlisted", "Unlisted", false) });
  await site(capabilities([]), { folder: path.join(root, "videos"), out, base: "/aula/" });
  const bundle = await bundleJson(out);
  const { root: kind, title, series: listed, media } = bundle;
  expect({ kind, title }).toEqual({ kind: "library", title: "My videos" });
  expect(listed.map((one) => [one.id, one.title, one.videos.map((video) => video.title)])).toEqual([
    ["opening", "Opening", ["Last 2"]],
    ["basics", "Basics", ["First 3", "Second 3"]],
    ["closing", "Closing", ["Intro 2"]],
  ]);
  // The page of each series: the app page with the title of the series, at the base path.
  for (const [id, seriesTitle] of [
    ["opening", "Opening"],
    ["basics", "Basics"],
    ["closing", "Closing"],
  ] as const) {
    const page = await fs.readFile(path.join(out, id, "index.html"), "utf8");
    expect(page).toContain(`<title>${seriesTitle}</title>`);
    expect(page).toContain('<base href="/aula/" />');
    // A page of the list plays no video: the head script does not download the voice there.
    expect(playsVideo(page)).toBe(false);
  }
  // The pages of a video play it.
  const videoPages = ["intro/index.html", "intro/article/index.html", "intro/slides/index.html"];
  for (const page of videoPages) expect(playsVideo(await fs.readFile(path.join(out, page), "utf8"))).toBe(true);
  expect(existsSync(path.join(out, "unlisted"))).toBe(false);
  expect(await fs.readFile(path.join(out, "media/02-basics/01-first/pictures/fig.png"), "utf8")).toBe("png-data");
  // Only the files that the code imports.
  expect(media).toEqual(["02-basics/01-first/pictures/fig.png"]);
  expect(existsSync(path.join(out, "media/02-basics/01-first/notes.md"))).toBe(false);
  expect(existsSync(path.join(out, "tree"))).toBe(false);
  expect(existsSync(path.join(out, "tree.json"))).toBe(false);
  const html = await fs.readFile(path.join(out, "index.html"), "utf8");
  expect(html).toContain('<base href="/aula/" />');
  expect(html).toContain("<title>My videos</title>");
  expect(playsVideo(html)).toBe(false);
});

// llms.txt of a library (#1642): the videos under the title of each series, as `##`; a series
// root lists them with no heading (the site of fixtures/series).
test("llms.txt of a library lists the videos under the title of each series", { timeout: 60_000 }, async () => {
  await using run = await videoRun(await nodeEngine());
  await using rootFolder = await temp();
  const root = rootFolder.path;
  await write(root, {
    ...ROOT_FILES,
    "index.ts": library("lib", "Library", [
      ["first", "First series", ["a", "b"]],
      ["second", "Second series", ["c"]],
    ]),
    "a/index.ts": emptyProject("a", "A", false),
    "b/index.ts": emptyProject("b", "B", false),
    "c/index.ts": emptyProject("c", "C", false) });
  await using outFolder = await temp();
  const out = outFolder.path;
  expect(await site(capabilities([]), { folder: root, out, base: null })).toBe(true);
  expect(await fs.readFile(path.join(out, "llms.txt"), "utf8")).toBe(
    "# Library\n\n## First series\n\n- [A](a/index.md)\n- [B](b/index.md)\n\n## Second series\n\n- [C](c/index.md)\n",
  );
  expect(existsSync(path.join(out, "first/index.html"))).toBe(true);
  expect(existsSync(path.join(out, "second/index.html"))).toBe(true);
});

// A series root is the page of its series (#1642): the site has no series page, but the root.
test("a series root has no series page; a rerun as a library writes them, and a rerun as a series removes them", async () => {
  await using run = await videoRun(await nodeEngine());
  await using rootFolder = await temp();
  const root = rootFolder.path;
  await write(root, {
    ...ROOT_FILES,
    "index.ts": seriesModule("s", "S", ["a"], ""),
    "a/index.ts": emptyProject("a", "A", false) });
  await using outFolder = await temp();
  const out = outFolder.path;
  expect(await site(capabilities([]), { folder: root, out, base: null })).toBe(true);
  expect(existsSync(path.join(out, "s"))).toBe(false);
  await write(root, { "index.ts": library("lib", "L", [["s", "S", ["a"]]]) });
  expect(await site(capabilities([]), { folder: root, out, base: null })).toBe(true);
  expect(await fs.readFile(path.join(out, "s/index.html"), "utf8")).toContain("<title>S</title>");
  await write(root, { "index.ts": seriesModule("s", "S", ["a"], "") });
  expect(await site(capabilities([]), { folder: root, out, base: null })).toBe(true);
  expect(existsSync(path.join(out, "s"))).toBe(false);
  expect(existsSync(path.join(out, "a/index.html"))).toBe(true);
});

test("two videos with one id are an error that names both titles", async () => {
  await using run = await videoRun(await nodeEngine());
  await using rootFolder = await temp();
  const root = rootFolder.path;
  await using outFolder = await temp();
  await write(root, {
    ...ROOT_FILES,
    "index.ts": seriesModule("s", "S", ["a", "b"], ""),
    "a/index.ts": emptyProject("same", "Alpha", false),
    "b/index.ts": emptyProject("same", "Beta", false) });
  await expect(site(capabilities([]), { folder: root, out: outFolder.path, base: null })).rejects.toThrow(
    'two parts of the site have the id "same": the video "Alpha" and the video "Beta"',
  );
});

test("draft: true videos stay out of the site list", async () => {
  await using run = await videoRun(await nodeEngine());
  await using rootFolder = await temp();
  const root = rootFolder.path;
  await using outFolder = await temp();
  const out = outFolder.path;
  const lines: string[] = [];
  await write(root, {
    ...ROOT_FILES,
    "index.ts": seriesModule("s", "T", ["01-done", "02-wip"], ""),
    "01-done/index.ts": emptyProject("done", "Done", false),
    "02-wip/index.ts": emptyProject("wip", "WIP", true) });
  await site(capabilities(lines), { folder: root, out, base: null });
  expect(lines).toContain(WIP_SKIPPED);
  expect(videosOf(await bundleJson(out))).toEqual([
    { id: "done", title: "Done", description: null, chapters: 0, views: ["video", "article", "slides"] },
  ]);
  expect(existsSync(path.join(out, "wip"))).toBe(false);
});

test("a video with a chapter that throws: no site is written, the error prints, and the site fails", async () => {
  await using run = await videoRun(await nodeEngine());
  await using rootFolder = await temp();
  const root = rootFolder.path;
  await using outFolder = await temp();
  const out = outFolder.path;
  const errs: string[] = [];
  const brokenChapter = [
    'import { AulaChapter, say } from "@beff/aula";',
    "export default AulaChapter({",
    '  id: "setup", heading: say`Setup`, metaphor: "a draft", camera: "off",',
    '  timeline: () => { throw new ReferenceError("halfEditedSymbol is not defined"); },',
    "});",
    "",
  ].join("\n");
  const broken = [
    'import { AulaVideo, say } from "@beff/aula";',
    'export default AulaVideo({ thumbnail: () => import("./thumbnail.ts"), id: "broken", music: false, title: say`Broken`, chapters: [() => import("./chapter.ts")] });',
    "",
  ].join("\n");
  await write(root, {
    ...ROOT_FILES,
    "index.ts": seriesModule("s", "T", ["01-good", "02-broken"], ""),
    ...chapterProject("good", undefined, undefined, "01-good/"),
    "02-broken/index.ts": broken,
    "02-broken/chapter.ts": brokenChapter });
  expect(await site(capabilities([], errs), { folder: root, out, base: null })).toBe(false);
  expect(errs.join("\n")).toContain("video broken, chapter 1: halfEditedSymbol is not defined");
  expect(await fs.readdir(out)).toEqual([]);
});

test(
  "aula site stops on a chapter that an import statement brings in (chapter-static-import)",
  { timeout: 120_000 },
  async () => {
    await using run = await videoRun(await nodeEngine());
    await using outFolder = await temp();
    const out = path.join(outFolder.path, "site");
    const folder = fileURLToPath(new URL("fixtures/static-chapter", import.meta.url));
    const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
    const ran = spawnSync("node", [cli, "site", out], { cwd: folder, encoding: "utf8" });
    expect(ran.status).toBe(1);
    expect(`${ran.stdout}${ran.stderr}`).toContain("error[chapter-static-import]");
    expect(existsSync(out)).toBe(false);
  },
);

test("aula site runs aula check first: a check error means no site and exit 1", { timeout: 120_000 }, async () => {
  await using run = await videoRun(await nodeEngine());
  await using rootFolder = await temp();
  const root = rootFolder.path;
  await using outFolder = await temp();
  const out = path.join(outFolder.path, "site");
  // A warning of a move is an error under the warningsAreErrors of aula.json: only the check sees it.
  const strictChapter = [
    'import { AulaChapter, m, paragraph, say, show } from "@beff/aula";',
    "export default AulaChapter({",
    '  id: "one", heading: say`One`, metaphor: "a square", camera: "off",',
    "  timeline: () => [paragraph({}, {}), say`A square appears.`, show`a square``25%`((s) => {",
    '    s.warn("strict-warning", "a warning that is an error here");',
    "    s.play(m.FadeIn(m.Square()));",
    "  })],",
    "});",
    "",
  ].join("\n");
  const strict = [
    'import { AulaVideo, say } from "@beff/aula";',
    'export default AulaVideo({ thumbnail: () => import("./thumbnail.ts"), id: "strict", music: false, title: say`Strict`, chapters: [() => import("./chapter.ts")] });',
    "",
  ].join("\n");
  await write(root, { ...aulaJson(undefined, true), "index.ts": strict, "chapter.ts": strictChapter });
  const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
  const ran = spawnSync("node", [cli, "site", out], { cwd: root, encoding: "utf8" });
  expect(ran.status).toBe(1);
  expect(ran.stdout).toContain("error[strict-warning]: a warning that is an error here");
  expect(existsSync(out)).toBe(false);
});

test("only drafts: skip lines and no site files, --include-drafts keeps them", async () => {
  await using run = await videoRun(await nodeEngine());
  await using rootFolder = await temp();
  const root = rootFolder.path;
  await using outFolder = await temp();
  const out = outFolder.path;
  const lines: string[] = [];
  await write(root, { ...ROOT_FILES, "index.ts": emptyProject("wip", "WIP", true) });
  expect(await site(capabilities(lines), { folder: root, out, base: null })).toBe(true);
  expect(lines).toEqual([WIP_SKIPPED]);
  expect(existsSync(path.join(out, "bundle.json"))).toBe(false);
  expect((await fs.readdir(out)).filter((name) => /^bundle-[0-9a-f]+\.json$/.test(name))).toEqual([]);
  const kept: string[] = [];
  expect(await site(capabilities(kept), { folder: root, out, base: null, includeDrafts: true })).toBe(true);
  expect(kept.some((line) => line.includes("skipping"))).toBe(false);
  expect(videosOf(await bundleJson(out))).toEqual([
    { id: "wip", title: "WIP", description: null, chapters: 0, views: ["video", "article", "slides"] },
  ]);
});

test("a second run replaces the files of the first", async () => {
  await using run = await videoRun(await nodeEngine());
  await using rootFolder = await temp();
  const root = rootFolder.path;
  await using outFolder = await temp();
  const out = outFolder.path;
  await write(root, {
    ...ROOT_FILES,
    "index.ts": seriesModule("s", "T", ["a", "b"], ""),
    "a/index.ts": emptyProject("a", "A", false),
    "b/index.ts": `import old from "./pictures/old.png";\nexport const picture = old;\n${emptyProject("b", "B", false)}`,
    "b/pictures/old.png": "old" });
  await site(capabilities([]), { folder: root, out, base: null });
  expect((await bundleJson(out)).media).toEqual(["b/pictures/old.png"]);
  await fs.rm(path.join(root, "b"), { recursive: true });
  await write(root, { ...ROOT_FILES, "index.ts": seriesModule("s", "T", ["a"], "") });
  await site(capabilities([]), { folder: root, out, base: null });
  const parsed = await bundleJson(out);
  expect(videosOf(parsed)).toEqual([
    { id: "a", title: "A", description: null, chapters: 0, views: ["video", "article", "slides"] },
  ]);
  expect(parsed.media).toEqual([]);
  expect(existsSync(path.join(out, "media/b/pictures/old.png"))).toBe(false);
  expect(existsSync(path.join(out, "a/index.html"))).toBe(true);
  expect(existsSync(path.join(out, "b"))).toBe(false);
});

// The site bundle at the build's name (#1314): same app build, same name on each run (the id is
// a hash of the app build's files, vite.ts); a run removes a bundle at the fixed name of an older
// version and one at another build's name, with the pages of the videos it listed.
test("the site bundle is named from the entry chunk, the same on each run, and older bundles go", async () => {
  await using run = await videoRun(await nodeEngine());
  await using rootFolder = await temp();
  const root = rootFolder.path;
  await using outFolder = await temp();
  const out = outFolder.path;
  await write(root, { ...ROOT_FILES, "index.ts": emptyProject("a", "A", false) });
  await write(out, {
    "bundle.json": JSON.stringify({ videos: [{ id: "old-one" }] }),
    "bundle-deadbeef.json": JSON.stringify({ _tag: "Right", right: { videos: [{ id: "old-two" }] } }),
    "old-one/index.html": "old page" });
  await site(capabilities([]), { folder: root, out, base: null });
  const html = await fs.readFile(path.join(out, "index.html"), "utf8");
  expect(await bundleFile(out)).toBe(`bundle-${entryId(html)}.json`);
  expect(existsSync(path.join(out, "bundle.json"))).toBe(false);
  expect(existsSync(path.join(out, "bundle-deadbeef.json"))).toBe(false);
  expect(existsSync(path.join(out, "old-one"))).toBe(false);
  await using againFolder = await temp();
  await site(capabilities([]), { folder: root, out: againFolder.path, base: null });
  expect(await bundleFile(againFolder.path)).toBe(await bundleFile(out));
});

test("an older site bundle that gives no videos is an error naming it, before the old site goes", async () => {
  await using run = await videoRun(await nodeEngine());
  await using rootFolder = await temp();
  const root = rootFolder.path;
  await using outFolder = await temp();
  const out = outFolder.path;
  await write(root, { ...ROOT_FILES, "index.ts": emptyProject("a", "A", false) });
  await write(out, {
    "bundle.json": JSON.stringify({ _tag: "Left", left: [] }),
    "old-one/index.html": "old page" });
  await expect(site(capabilities([]), { folder: root, out, base: null })).rejects.toThrow(
    /bundle\.json: Failed to decode one of \(\(right\) expected object \| \(videos\) expected array\)/,
  );
  expect(existsSync(path.join(out, "old-one/index.html"))).toBe(true);
});

test("a run removes the weight files and the stems of an older version, and writes none", async () => {
  await using run = await videoRun(await nodeEngine());
  await using rootFolder = await temp();
  const root = rootFolder.path;
  await using outFolder = await temp();
  const out = outFolder.path;
  await write(root, { ...ROOT_FILES, "index.ts": emptyProject("a", "A", false) });
  await fs.writeFile(path.join(out, "aula-voice.avw"), "stale");
  await fs.writeFile(path.join(out, "aula-voice-deadbeefcafe.avw"), "stale-hash");
  await write(out, { "music/v0.1.0/pulse-0.wav": "stale stem" });
  await site(capabilities([]), { folder: root, out, base: null });
  expect(await weightFiles(out)).toEqual([]);
  expect(existsSync(path.join(out, "music"))).toBe(false);
});

test(
  "--copy-assets: the site has the files of aula-voice and the stems of each bed, and the page loads them from there",
  { timeout: 60_000 },
  async () => {
    await using run = await videoRun(await nodeEngine());
    await using rootFolder = await temp();
    const root = rootFolder.path;
    await using outFolder = await temp();
    const out = outFolder.path;
    await write(root, {
      ...ROOT_FILES,
      "index.ts": seriesModule("s", "T", ["a", "b", "c", "d"], ""),
      "a/index.ts": music("a", "a"),
      "b/index.ts": music("b", "b"),
      "c/index.ts": emptyProject("c", "C", false),
      "d/index.ts": music("d", "d").replace("title:", "draft: true, title:") });
    const lines: string[] = [];
    await site(capabilities(lines), { folder: root, out, base: "/videos/", copyAssets: true });
    const files = [AULA_VOICE_WEIGHTS, ...pickBed(engine, "major-125", "a"), ...pickBed(engine, "major-125", "b")].map(
      assetPath,
    );
    const kept = (await fs.readdir(path.join(out, SITE_ASSETS), { recursive: true })).filter((name) =>
      statSync(path.join(out, SITE_ASSETS, name)).isFile(),
    );
    expect(kept.toSorted()).toEqual([...new Set(files)].toSorted());
    for (const file of files) expect(await fs.readFile(path.join(out, SITE_ASSETS, file), "utf8")).toBe(file);
    // The draft's bed is not in the site.
    for (const stem of pickBed(engine, "major-125", "d").filter((file) => !files.includes(assetPath(file))))
      expect(existsSync(path.join(out, SITE_ASSETS, assetPath(stem)))).toBe(false);
    for (const page of ["index.html", "a/index.html"]) {
      expect(hostsOf(await fs.readFile(path.join(out, page), "utf8"))).toEqual({
        voice: SITE_ASSETS,
        voicePt: SITE_ASSETS,
        voiceEs: SITE_ASSETS,
        music: SITE_ASSETS,
        phonon: SITE_ASSETS,
        language: "en",
        voices: ["aula/aula"] });
    }
    expect(lines.at(-1)).toMatch(new RegExp(`: 3 videos, ${String(new Set(files).size)} files, `));

    // A run with no --copy-assets removes the copies, and the page loads the files from the hosts.
    await site(capabilities([]), { folder: root, out, base: null });
    expect(existsSync(path.join(out, SITE_ASSETS))).toBe(false);
    expect(hostsOf(await fs.readFile(path.join(out, "index.html"), "utf8"))).toEqual({
      voice: AULA_VOICE_HOST,
      voicePt: AULA_VOICE_HOST_PT,
      voiceEs: AULA_VOICE_HOST_ES,
      music: MUSIC_HOST,
      phonon: PHONON_HOST,
      language: "en" });
  },
);

test("--copy-assets copies the Phonon files of the voices of bundle.voices, and the dialog lists only those (#1560)", async () => {
  await using run = await videoRun(await nodeEngine());
  await using rootFolder = await temp();
  const root = rootFolder.path;
  await using outFolder = await temp();
  const out = outFolder.path;
  await write(root, {
    ...aulaJson({ voices: ["phonon/maeve", "phonon/hugh"] }),
    "index.ts": seriesModule("s", "T", ["a", "b"], ' theme: { narration: { narrator: "phonon/hugh" } },'),
    "a/index.ts": emptyProject("a", "A", false).replace(
      "title:",
      'theme: { narration: { narrator: "phonon/maeve" } }, title:',
    ),
    "b/index.ts": emptyProject("b", "B", false) });
  await site(capabilities([]), { folder: root, out, base: null, copyAssets: true });
  const files = [
    assetPath(AULA_VOICE_WEIGHTS),
    ...[...VOICES["phonon/maeve"].files, ...VOICES["phonon/hugh"].files].map((file) => file.path),
  ];
  for (const file of files) expect(existsSync(path.join(out, SITE_ASSETS, file))).toBe(true);
  expect(hostsOf(await fs.readFile(path.join(out, "index.html"), "utf8"))).toMatchObject({
    voices: voices.filter((voice) => ["aula/aula", "phonon/maeve", "phonon/hugh"].includes(voice)) });
  // `"all"` bundles every voice.
  await write(root, aulaJson({ voices: "all" }));
  await site(capabilities([]), { folder: root, out, base: null, copyAssets: true });
  expect(existsSync(path.join(out, SITE_ASSETS, VOICES["phonon/freya"].files[0]?.path ?? ""))).toBe(true);
});

test("--copy-assets stops at a voice of a video that bundle.voices does not have; with no --copy-assets, bundle does nothing (#1560)", async () => {
  await using run = await videoRun(await nodeEngine());
  await using rootFolder = await temp();
  const root = rootFolder.path;
  await using outFolder = await temp();
  const out = outFolder.path;
  await write(root, {
    ...aulaJson({ voices: ["phonon/maeve"] }),
    "index.ts": seriesModule("s", "T", ["intro"], ""),
    "intro/index.ts": emptyProject("intro", "A", false).replace(
      "title:",
      'theme: { narration: { narrator: "phonon/hugh" } }, title:',
    ) });
  await expect(site(capabilities([]), { folder: root, out, base: null, copyAssets: true })).rejects.toThrow(
    'video "intro" recommends "phonon/hugh", but --copy-assets bundles only the voices in bundle.voices of aula.json, and "phonon/hugh" is not there',
  );
  expect(existsSync(path.join(out, "index.html"))).toBe(false);
  // A root with no bundle field bundles only the aula voice.
  await write(root, { "aula.json": JSON.stringify({ entry: "./index.ts", theme: "./theme.ts", language: "en" }) });
  await expect(site(capabilities([]), { folder: root, out, base: null, copyAssets: true })).rejects.toThrow(
    /video "intro" recommends "phonon\/hugh"/,
  );
  await site(capabilities([]), { folder: root, out, base: null });
  expect(existsSync(path.join(out, SITE_ASSETS))).toBe(false);
  expect(hostsOf(await fs.readFile(path.join(out, "index.html"), "utf8"))).not.toHaveProperty("voices");
});

test("a folder with no aula.json, a missing folder and an output inside the folder stop the command", async () => {
  await using run = await videoRun(await nodeEngine());
  await using rootFolder = await temp();
  const root = rootFolder.path;
  await write(root, { "notes.md": "# Notes\n", "a/index.ts": emptyProject("a", "A", false) });
  await using outFolder = await temp();
  const out = outFolder.path;
  const options = { base: null };
  await expect(site(capabilities([]), { ...options, folder: root, out })).rejects.toThrow(`no aula.json in ${root}`);
  await expect(site(capabilities([]), { ...options, folder: path.join(root, "none"), out })).rejects.toThrowError(
    /is not a folder/,
  );
  await expect(site(capabilities([]), { ...options, folder: root, out: path.join(root, "out") })).rejects.toThrowError(
    /hold each other/,
  );
});

test("the title and the base path go into the page, escaped", async () => {
  await using run = await videoRun(await nodeEngine());
  const html = "<html><head>\n<title>x</title></head></html>";
  expect(pageHtml(html, 'A & "B" <c>', "/a/")).toBe(
    '<html><head>\n    <base href="/a/" />\n<title>A &amp; &quot;B&quot; &lt;c&gt;</title></head></html>',
  );
  expect(pageHtml(html, "T", null)).toBe("<html><head>\n<title>T</title></head></html>");
  expect(
    videoHtml(
      html,
      "Site",
      { title: "A & B", description: 'Say "hi" <now>.' },
      null,
      "video",
      (view) => uiStrings("en").views[view],
    ),
  ).toBe(
    '<html data-aula-video><head>\n    <base href="../" />\n<title>A &amp; B</title>\n    <meta property="og:title" content="A &amp; B" />\n    <meta property="og:description" content="Say &quot;hi&quot; &lt;now&gt;." /></head></html>',
  );
});

test("a site with music beds has no stems: the page loads them from their host", async () => {
  await using run = await videoRun(await nodeEngine());
  await using rootFolder = await temp();
  const root = rootFolder.path;
  await using outFolder = await temp();
  const out = outFolder.path;
  await write(root, {
    ...ROOT_FILES,
    "index.ts": seriesModule("s", "Music", ["01-a", "02-b"], ""),
    "01-a/index.ts": music("a", "video-22"),
    "02-b/index.ts": music("b", "video-23") });
  expect(await site(capabilities([]), { folder: root, out, base: null })).toBe(true);
  expect((await fs.readdir(out, { recursive: true })).filter((name) => name.endsWith(".wav"))).toEqual([]);
});

const PROJECT_FONTS = fileURLToPath(new URL("../../../fixtures/video-fonts", import.meta.url));

test("the site of fixtures/video-fonts has its four font files in media/", async () => {
  await using run = await videoRun(await nodeEngine());
  // A root of the one video: its files and the packages of fixtures/, linked.
  await using rootFolder = await temp();
  const root = rootFolder.path;
  await write(root, ROOT_FILES);
  for (const name of await fs.readdir(PROJECT_FONTS)) {
    await fs.symlink(path.join(PROJECT_FONTS, name), path.join(root, name));
  }
  await fs.symlink(path.join(PROJECT_FONTS, "../node_modules"), path.join(root, "node_modules"));
  await using outFolder = await temp();
  const out = outFolder.path;
  expect(await site(capabilities([]), { folder: root, out, base: null })).toBe(true);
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

/** Each file of the site in `out`, by its path, with its bytes. */
async function siteBytes(out: string): Promise<Map<string, Buffer>> {
  const found = new Map<string, Buffer>();
  for (const file of (await fs.readdir(out, { recursive: true })).toSorted()) {
    const at = path.join(out, file);
    if (statSync(at).isFile()) found.set(file.split(path.sep).join("/"), await fs.readFile(at));
  }
  return found;
}

// A kit ships its files (#922). Each file has one name: its real path from the root, after the
// links (#1072). The series fixtures/kit-logo gives the kit's card and font to its videos, and its
// kit logo-kit is a link from fixtures/node_modules to kit-logo/logo-kit, a folder in the root.
test(
  "the site of fixtures/kit-logo has each file of its linked kit one time, at the name that aula check gives it",
  { timeout: 120_000 },
  async () => {
    await using run = await videoRun(await nodeEngine());
    await using outFolder = await temp();
    const out = outFolder.path;
    const folder = fileURLToPath(new URL("../../../fixtures/kit-logo", import.meta.url));
    expect(await site(capabilities([]), { folder, out, base: null })).toBe(true);
    // The files that the code imports: not the logo of talk/brand/, which no module imports.
    const { media } = await bundleJson(out);
    expect(media).toEqual([
      "logo-kit/brand/logo.svg",
      "logo-kit/fonts/NotoSansMono-Regular.ttf",
      "own-logo/brand/logo.svg",
    ]);
    const written = [...(await siteBytes(out)).keys()].filter((file) => file.startsWith("media/"));
    expect(written).toEqual(media.map((file) => `media/${file}`));
    for (const file of media) {
      expect(await fs.readFile(path.join(out, "media", file))).toEqual(await fs.readFile(path.join(folder, file)));
    }

    // `aula check` in the folder: the host of Node names each file that the videos read.
    const disk = host(capabilities([]), engine, folder);
    const asked = new Set<string>();
    const reading: Host = {
      ...disk,
      media: (file) => {
        asked.add(file);
        return disk.media?.(file);
      } };
    const kitLogo = await loadEntry(capabilities([]), (url) => import(url), folder, folder, [], undefined);
    for (const lazy of resolveVideos(kitLogo.entry, inputsOf(kitLogo, recommendedVoice, undefined)).videos) {
      const video = await resolveChapters(lazy);
      narrationScript(engine, video, texts(video, reading)).forEach((cues, index) => {
        const drawn = renderChapter(video, index, { host: reading, narration: estimateNarration(engine, cues, "en") });
        expect(drawn.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
      });
    }
    expect([...asked].toSorted()).toEqual([
      "logo-kit/brand/logo.svg",
      "logo-kit/fonts/NotoSansMono-Regular.ttf",
      "own-logo/brand/logo.svg",
    ]);

    // The same bytes on each run.
    await using againFolder = await temp();
    expect(await site(capabilities([]), { folder, out: againFolder.path, base: null })).toBe(true);
    expect(await siteBytes(againFolder.path)).toEqual(await siteBytes(out));
  },
);

/** A video that imports the linked kit `kit`. */
const kitVideo = (id: string): string =>
  `import { AulaVideo, m, say } from "@beff/aula";\nimport { logo } from "kit";\nexport default AulaVideo({ thumbnail: () => import("./thumbnail.ts"), id: "${id}", music: false, title: say\`Video\`, storyboard: String(logo !== undefined), chapters: [] });\n`;

// A `file:` kit in the root, which 2 videos of a series use: node_modules/kit is a link to ./kit.
test("a linked kit that 2 videos use: each file of the kit has one path in media/ and in the site bundle", async () => {
  await using run = await videoRun(await nodeEngine());
  await using rootFolder = await temp();
  const root = rootFolder.path;
  await using outFolder = await temp();
  const out = outFolder.path;
  await write(root, {
    "package.json": JSON.stringify({ name: "videos", private: true, dependencies: { kit: "file:./kit" } }),
    "kit/package.json": JSON.stringify({ name: "kit", private: true, type: "module", exports: "./index.ts" }),
    "kit/index.ts": `import logo from "./brand/logo.svg";\nexport { logo };\n`,
    "kit/brand/logo.svg": '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>',
    "one/index.ts": kitVideo("one"),
    "two/index.ts": kitVideo("two"),
    ...ROOT_FILES,
    "index.ts": `import { AulaSeries } from "@beff/aula";\nimport one from "./one/index.ts";\nimport two from "./two/index.ts";\nexport default AulaSeries({ id: "kits", title: "Kits", videos: [one, two] });\n` });
  await fs.mkdir(path.join(root, "node_modules"));
  await fs.symlink("../kit", path.join(root, "node_modules", "kit"));
  expect(await site(capabilities([]), { folder: root, out, base: null })).toBe(true);
  const bundle = await bundleJson(out);
  const { media } = bundle;
  expect(videosOf(bundle).map((each) => each.id)).toEqual(["one", "two"]);
  expect(media).toEqual(["kit/brand/logo.svg"]);
  const written = [...(await siteBytes(out)).keys()].filter((file) => file.startsWith("media/"));
  expect(written).toEqual(["media/kit/brand/logo.svg"]);
});

// A video is a series of one (#1072): a root that exports a video and a root that is a series of
// that one video go through the same code path, so their sites have the same site bundle shape,
// the same videos and the same media.
test("a root that exports a video and a root that is a series of that video give the same site bundle shape and media", async () => {
  await using run = await videoRun(await nodeEngine());
  const video = `import { AulaVideo, m, say } from "@beff/aula";\nimport a from "./pictures/a.svg";\nexport const picture = a;\nexport default AulaVideo({ thumbnail: () => import("./thumbnail.ts"), id: "solo", music: false, title: say\`Solo\`, chapters: [] });\n`;
  const picture = '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>';
  await using videoRoot = await temp();
  await write(videoRoot.path, { ...ROOT_FILES, "index.ts": video, "pictures/a.svg": picture });
  await using seriesRoot = await temp();
  await write(seriesRoot.path, {
    "video.ts": video,
    ...ROOT_FILES,
    "index.ts": `import { AulaSeries } from "@beff/aula";\nimport solo from "./video.ts";\nexport default AulaSeries({ id: "solos", title: "Solo", videos: [solo] });\n`,
    "pictures/a.svg": picture });
  const sites = [];
  for (const root of [videoRoot.path, seriesRoot.path]) {
    await using outFolder = await temp();
    expect(await site(capabilities([]), { folder: root, out: outFolder.path, base: null })).toBe(true);
    const json: SiteBundleJson = JSON.parse(
      await fs.readFile(path.join(outFolder.path, await bundleFile(outFolder.path)), "utf8"),
    );
    // The files of the code have the hashes of their code, which differs.
    const files = (await fs.readdir(outFolder.path, { recursive: true }))
      .filter((file) => !/^(assets|code)\//.test(file) && statSync(path.join(outFolder.path, file)).isFile())
      .map((file) => file.split(path.sep).join("/"))
      .toSorted();
    sites.push({ json, files, index: await fs.readFile(path.join(outFolder.path, "index.html"), "utf8") });
  }
  const [one, ofOne] = sites;
  if (one?.json._tag !== "Right" || ofOne?.json._tag !== "Right") throw new Error("a site has diagnostics");
  // A description that a root does not give is null or out of the JSON: the same to the app.
  expect(withDescription(ofOne.json.right)).toEqual(withDescription(one.json.right));
  expect(videosOf(ofOne.json.right)).toEqual(videosOf(one.json.right));
  expect(videosOf(one.json.right)).toEqual([
    { id: "solo", title: "Solo", description: null, chapters: 0, views: ["video", "article", "slides"] },
  ]);
  expect([one.json.right.root, ofOne.json.right.root]).toEqual(["video", "series"]);
  expect(ofOne.json.right.title).toBe(one.json.right.title);
  expect(ofOne.json.right.media).toEqual(one.json.right.media);
  expect(one.json.right.media).toEqual(["pictures/a.svg"]);
  expect(ofOne.files).toEqual(one.files);
  // The root of a video root plays the video; the root of a series is the page of the series.
  expect(playsVideo(one.index)).toBe(true);
  expect(playsVideo(ofOne.index)).toBe(false);
});

test("each file of the built page, and each kind of media file, has a content type", async () => {
  await using run = await videoRun(await nodeEngine());
  const page = fileURLToPath(new URL("../web/site/", import.meta.url));
  const files = (await fs.readdir(page, { recursive: true, withFileTypes: true })).filter((entry) => entry.isFile());
  expect(files.length).toBeGreaterThan(0);
  expect(files.map((entry) => entry.name).filter((name) => contentType(name) == null)).toEqual([]);
  const media = [...ASSET_EXTENSIONS.map((extension) => `a.${extension}`), "a.JPG"];
  expect(media.filter((name) => contentType(name) == null)).toEqual([]);
  expect(contentType("index.html")).toBe("text/html; charset=utf-8");
  expect(contentType("a/b.ts")).toBeUndefined();
  expect(contentType("a/b.MP4")).toBe("video/mp4");
});

test("inside: a file named ..x is inside its folder, and .. is outside", async () => {
  await using run = await videoRun(await nodeEngine());
  expect(inside("/root", "/root")).toBe(true);
  expect(inside("/root", "/root/..x")).toBe(true);
  expect(inside("/root", "/root/sub/..x")).toBe(true);
  expect(inside("/root", "/root/sub/file.png")).toBe(true);
  expect(inside("/root", "/root/../secret")).toBe(false);
  expect(inside("/root/sub", "/root")).toBe(false);
  expect(inside("/root", "/other")).toBe(false);
  expect(inside("/root", "/rootx/file")).toBe(false);
  // `within` (the server's form) gives the path from the folder, "." for the folder itself.
  expect(within("/root", "/root")).toBe(".");
  expect(within("/root", "/root/..x")).toBe("..x");
  expect(within("/root", "/root/sub/file.png")).toBe(path.join("sub", "file.png"));
  expect(within("/root", "/root/../secret")).toBeNull();
  expect(within("/root/sub", "/root")).toBeNull();
});

test("a pt-BR and an es page (#1459, #1418): the lang, the hosts language and the splash in their language; English titles unchanged", async () => {
  await using run = await videoRun(await nodeEngine());
  const hosts = JSON.stringify({
    voice: "https://voice.example/",
    music: "https://music.example/",
    phonon: "https://phonon.example/",
    language: "en" });
  const html = [
    '<html lang="en">',
    `<head><title>Aula videos</title><script id="${HOSTS_ID}" type="application/json">${hosts}</script></head>`,
    '<body><div id="splash"><p class="splash-status" role="status">Loading aula…</p>',
    '<ul class="splash-stages">',
    '<li data-stage="app" data-mode="loading"><span class="splash-label">App</span><span class="splash-detail">Loading…</span></li>',
    '<li data-stage="engine" data-mode="waiting"><span class="splash-label">Engine</span><span class="splash-detail">Waiting</span></li>',
    '<li data-stage="videos" data-mode="waiting"><span class="splash-label">Videos</span><span class="splash-detail">Waiting</span></li>',
    '<li data-stage="voice" data-mode="waiting"><span class="splash-label">Voice</span><span class="splash-detail">Waiting</span></li>',
    "</ul>",
    '<noscript><p class="splash-status">aula needs JavaScript to run.</p></noscript></div>',
    '<script>var t="The app did not load. Reload the page.";var e="This page is not cross-origin isolated, so the voices cannot run.";</script>',
    "</body></html>",
  ].join("");
  const page = pageInLanguage(html, "pt-BR");
  expect(page).toContain('<html lang="pt-BR"');
  expect(hostsOf(page)).toEqual({
    voice: "https://voice.example/",
    music: "https://music.example/",
    phonon: "https://phonon.example/",
    tagger: TAGGER_HOSTS["pt-BR"],
    language: "pt-BR" });
  expect(page).toContain("Carregando o aula…");
  expect(page).toContain(">Aplicativo<");
  expect(page).toContain(">Mecanismo<");
  expect(page).toContain(">Vídeos<");
  expect(page).toContain(">Voz<");
  expect(page).toContain(">Carregando…<");
  expect(page).toContain(">Aguardando<");
  expect(page).toContain("o aula precisa de JavaScript para funcionar.");
  expect(page).toContain("O aplicativo não carregou. Recarregue a página.");
  expect(page).not.toContain("Loading aula…");
  expect(page).not.toContain("The app did not load.");
  expect(page).toContain("Esta página não está isolada entre origens, então as vozes não podem funcionar.");
  expect(page).not.toContain("cross-origin isolated, so the voices");
  // An es page (#1418): its lang, its hosts language and its splash in Spanish.
  const spanish = pageInLanguage(html, "es");
  expect(spanish).toContain('<html lang="es"');
  expect(hostsOf(spanish)).toEqual({
    voice: "https://voice.example/",
    music: "https://music.example/",
    phonon: "https://phonon.example/",
    tagger: TAGGER_HOSTS.es,
    language: "es" });
  expect(spanish).toContain("Cargando aula…");
  expect(spanish).toContain(">Aplicación<");
  expect(spanish).not.toContain("Loading aula…");
  // An en page has no tagger host, and only an es page names the Spanish tagger.
  expect(hostsOf(pageInLanguage(html, "en"))).not.toHaveProperty("tagger");
  expect(pageInLanguage(html, "en")).not.toContain("es_core_news_sm");
  expect(page).not.toContain("es_core_news_sm");
  expect(spanish).toContain("es_core_news_sm");
  // The served title of another view, in the language of its root (#1459).
  const titled = videoHtml(
    html,
    "Site",
    { title: "Start Here", description: null },
    null,
    "article",
    (view) => uiStrings("pt-BR").views[view],
  );
  expect(titled).toContain("<title>Start Here · Artigo</title>");
  const english = videoHtml(
    html,
    "Site",
    { title: "Start Here", description: null },
    null,
    "article",
    (view) => uiStrings("en").views[view],
  );
  expect(english).toContain("<title>Start Here · Article</title>");
});
