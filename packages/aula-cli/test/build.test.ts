import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { Window } from "happy-dom";
import { afterAll, expect, test } from "vitest";

import { PROVIDED_IMPORTS } from "aula-project";
import { pickBed } from "aula-music";
import { texts } from "aula-video";
import type { FsCapability } from "aula-voice/node";
import {
  getEngine,
  ASSET_EXTENSIONS,
  faviconHref,
  type Host,
  estimateNarration,
  narrationScript,
  PAGE_DATA_ID,
  type AssetsCapability,
  type PinnedFile,
  type SiteList,
  type SiteListJson,
  type TexCapability,
  type RunStorageCapability,
  VIDEO_PAGE_MARK,
  type Video,
} from "aula-engine";
import { catalogLanguage, catalogVoice, resolveChapters, renderChapter, videoRun } from "@beff/aula";
import type { EnvCapability, HostedFilesCapability } from "../src/capabilities.ts";
import type { ClockCapability, Http, HttpCapability, LogCapability } from "aula-engine/capability";
import { type BuildBuilt, cueHash, Parsers as CloudParsers, readMetadata, sentenceTexts } from "aula-cloud-core";
import type { NarratorCapability } from "aula-voice";
import type { SpawnCapability } from "aula-project/node";

import { collectingLog, fakeNarrator, lineLog, oneNarrator, testFs } from "./fixtures/capabilities.ts";
import { stillClock } from "./fixtures/clock.ts";
import { withThumbnails } from "./fixtures/thumbnail-module.ts";
import { parseArgs } from "../src/args.ts";
import { narrate } from "../src/cloud-narration.ts";
import { buildSite, runBuild } from "../src/build.ts";
import { withRepository } from "../src/workspace-load.ts";
import { nodeEngine } from "@beff/aula/node";

/** The engine of the tests. */
/** The root bag of a test. */
const tested = await nodeEngine();

/** The engine's catalog, the English aula voice's weight file, and the voices of an English site. */
const catalogNow = () => getEngine(tested).site.catalog();
const aulaVoiceWeights = () => {
  const catalog = catalogNow();
  const file = catalogVoice(catalog, catalogLanguage(catalog, "en").defaultVoice).files[0];
  if (file == null) throw new Error("the English default voice has no file");
  return file;
};
/** The voices of a site of `aula build` in English: the aula voice of the language and the Phonon
 * voices, but no voice of aula-cloud. */
const englishVoices = () => {
  const catalog = catalogNow();
  return catalog.voices
    .filter((voice) => catalogLanguage(catalog, "en").locales.includes(voice.locale))
    .map((voice) => voice.id);
};
/** The `weights` of the page data, with the weight file at `url`. */
const weightsAt = (url: string | undefined | null) => ({ ...aulaVoiceWeights(), url });

const FIXTURES = fileURLToPath(new URL("../../../fixtures", import.meta.url));
const SERIES = path.join(FIXTURES, "series");
type SiteCapabilities =
  | AssetsCapability
  | RunStorageCapability
  | TexCapability
  | FsCapability
  | HostedFilesCapability
  | LogCapability;

/** The sorted keys of the bundle `right`, with `description` whether the repository gives one or not. */
const withDescription = (right: SiteList): string[] => [...new Set([...Object.keys(right), "description"])].toSorted();

/** The capabilities of a site: the files, the lines it prints in `lines`, and hosted files whose
 * bytes are their own path (the asset cache is not used). */
function capabilities(lines: string[], errLines?: string[] | null | undefined): Capabilities<SiteCapabilities> {
  return Capabilities.create<SiteCapabilities>({
    ...tested,
    fs: testFs,
    hostedFiles: (files) => Promise.resolve(files.map((file) => new TextEncoder().encode(file.path))),
    log: lineLog(lines, errLines),
  });
}

/** The videos of a site list, in the order of its series. */
const videosOf = (bundle: SiteList): Video[] => bundle.series.flatMap((series) => series.videos);

/** The data of the page `html`: the JSON of its element `PAGE_DATA_ID`. */
function pageDataOf(html: string): unknown {
  const element = new RegExp(`<script id="${PAGE_DATA_ID}"[^>]*>([^<]*)</script>`).exec(html);
  return JSON.parse(element?.[1] ?? "null");
}

/** The host of a page of `aula build`: a static host, with the version of the site. */
const STATIC = { kind: "static", version: expect.stringMatching(/^[0-9a-f]{64}$/) };

/** The folder of the copies of the hosted files in a site. */
const COPIES = "aula-cdn";

/** The copy of `file` in a site, from its root (`site-paths` of the engine). */
function copyOf(file: PinnedFile): string {
  const options = { series: [], hosted: [file], localAssets: true };
  return getEngine(tested).site.sitePaths([], options).hosted[0]?.url ?? "";
}

/** `file` on its host (`hosted-files` of the engine). */
const placeOf = (file: PinnedFile) => getEngine(tested).site.hostedFiles([file], undefined)[0];

/** The site list name in the data of a page: `site-<hash>.json`. */
const LIST = expect.stringMatching(/^site-[0-9a-f]{8}\.json$/);

/** The files of `out` whose name ends with `.avw`. */
async function weightFiles(out: string): Promise<string[]> {
  return (await fs.readdir(out, { recursive: true })).filter((name) => name.endsWith(".avw"));
}

/** The hash in the name of a file of a site. */
const HASH = /-[0-9a-f]{8}(?=\.[^./]+$)/;

/** A new temporary folder: `await using` removes it. */
async function temp(): Promise<fs.DisposableTempDir> {
  return fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-site-"));
}

/** The `aula.json` of a repository whose entry is `index.ts`, and its theme module, with the `bundle`
 * field `bundle` and the `warningsAreErrors` field `warningsAreErrors`. */
const aulaJson = (bundle: unknown, warningsAreErrors?: boolean | null | undefined): Record<string, string> => ({
  "aula.json": JSON.stringify({ entry: "./index.ts", theme: "./theme.ts", language: "en", bundle, warningsAreErrors }),
  "theme.ts": "export default {};\n",
});

/** The `aula.json` of a repository whose entry is `index.ts`, and its theme module. */
const ROOT_FILES = aulaJson(undefined);

/** Writes `files` in `repository`, with the thumbnail module of each video that imports one. */
async function write(repository: string, files: Record<string, string>): Promise<void> {
  for (const [file, text] of Object.entries(withThumbnails(files))) {
    await fs.mkdir(path.dirname(path.join(repository, file)), { recursive: true });
    await fs.writeFile(path.join(repository, file), text);
  }
}

/** The name of the site list of the site in `out`: `site-<hash>.json`, the one such file at its
 * root (#1314). */
async function listFile(out: string): Promise<string> {
  const names = (await fs.readdir(out)).filter((name) => /^site-[0-9a-f]+\.json$/.test(name));
  const [name] = names;
  if (name == null || names.length !== 1) {
    throw new Error(`the site in ${out} has no single site-<hash>.json: ${names.join(", ")}`);
  }
  return name;
}

/** The site in `out`: the `Right` of its site list, which a site always has. */
async function listJson(out: string): Promise<SiteList> {
  const file = await listFile(out);
  const json: SiteListJson = JSON.parse(await fs.readFile(path.join(out, file), "utf8"));
  if (json._tag === "Left") throw new Error("the site list has diagnostics");
  return json.right;
}

/** The manifest of a video bundle (`aula-bundle-<hash>.json`), as the engine writes it. */
interface Manifest {
  format: number;
  aula: string;
  id: string;
  entry: string;
  media: Record<string, string>;
  files: { path: string; sha256: string; bytes: number }[];
}

/** The manifest of the bundle of the video `id` of the site in `out`. */
async function manifestOf(out: string, id: string): Promise<Manifest> {
  const listed = (await listJson(out)).paths.videos.find((video) => video.id === id);
  if (listed == null) throw new Error(`the site has no video ${id}`);
  return JSON.parse(await fs.readFile(path.join(out, id, listed.manifest), "utf8"));
}

/** The file in the site `out` of `file` (a path from the repository), which the video `id` imports. */
async function mediaFile(out: string, id: string, file: string): Promise<string> {
  const at = (await manifestOf(out, id)).media[file];
  if (at == null) throw new Error(`the video ${id} has no file ${file}`);
  return path.join(out, id, at);
}

/** The site path of `to`, a path from the folder of the file `from`. */
const beside = (from: string, to: string): string => path.posix.join(path.posix.dirname(from), to);

/** The file at the URL `href` of a site. */
const pageFile = (href: string): string => (href === "" || href.endsWith("/") ? `${href}index.html` : href);

/** The names in the site in `out` that break its rules, each with its problem. The name of each file
 * but the pages, `llms.txt` and the files of the player and of the CDN has the hash of the bytes of
 * the file, and each file that a page or another file names is in the site. */
async function wrongNames(out: string): Promise<string[]> {
  const files = await siteBytes(out);
  const wrong: string[] = [];
  const named = (by: string, file: string): void => {
    if (!files.has(file)) wrong.push(`${by} names ${file}, which is not in the site`);
  };
  for (const [file, bytes] of files) {
    if (/^aula-(npm|cdn)\//.test(file)) continue;
    const text = bytes.toString("utf8");
    if (file.endsWith(".html")) {
      named(file, String(Reflect.get(Object(pageDataOf(text)), "list")));
      named(file, /"(isolation-[^"]+)"/.exec(text)?.[1] ?? "an isolation worker");
      for (const [, href = ""] of text.matchAll(/ (?:src|href)="(?!data:|https?:|\.\.\/|\.\/?")([^"]*)"/g)) {
        named(file, pageFile(href.replace(/^\.\//, "")));
      }
      continue;
    }
    if (file === "llms.txt") {
      for (const [, href = ""] of text.matchAll(/\]\(([^)]*)\)/g)) named(file, pageFile(href));
      continue;
    }
    const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 8);
    if (/-([0-9a-f]{8})\.[^./]+$/.exec(file)?.[1] !== hash) wrong.push(`${file} has the hash ${hash}`);
    if (/^[^/]+\/code\/.*\.js$/.test(file)) {
      const map = /^\/\/# sourceMappingURL=(.*)$/m.exec(text)?.[1];
      if (map != null) named(file, beside(file, map));
      for (const [, to = ""] of text.matchAll(/^(?:import|\}|import .*) ?(?:from )?"(\.[^"]+)";$/gm))
        named(file, beside(file, to));
      // A series has one entry file: it can load a chapter that is in the bundle of another video.
      for (const [, to = ""] of text.matchAll(/import\("(\.[^"]+)"\)/g)) {
        const at = beside(file, to).replace(/^[^/]+\//, "");
        if (![...files.keys()].some((one) => one.endsWith(`/${at}`))) named(file, beside(file, to));
      }
    }
    if (/\/aula-bundle-/.test(file)) {
      const manifest: Manifest = JSON.parse(text);
      const all = [manifest.entry, ...Object.values(manifest.media), ...manifest.files.map((one) => one.path)];
      for (const one of all) named(file, beside(file, one));
    }
  }
  const { paths, files: listed } = await listJson(out);
  const list = await listFile(out);
  for (const file of listed) named(list, file);
  for (const video of paths.videos) named(list, `${video.id}/${video.manifest}`);
  return wrong;
}

/** The files that the videos of the site in `out` import, by their paths from the repository, each
 * one time, sorted. */
async function mediaOf(out: string): Promise<string[]> {
  const { paths } = await listJson(out);
  const media = await Promise.all(
    paths.videos.map(async (video) => Object.keys((await manifestOf(out, video.id)).media)),
  );
  return [...new Set(media.flat())].toSorted();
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
  ].join("\n"),
});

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
 * it: its folder, the lines it printed, and the result of `buildSite`. The tests do not change it. */
let seriesSite: Promise<{ out: string; lines: string[]; ok: boolean }> | undefined | null;
const seriesFolder = await temp();
afterAll(async () => {
  await seriesFolder[Symbol.asyncDispose]();
});
/** Builds the site of fixtures/series and gives its folder, lines and result. */
async function buildSeriesSite(): Promise<{ out: string; lines: string[]; ok: boolean }> {
  const out = seriesFolder.path;
  const lines: string[] = [];
  const ok = await buildSite(capabilities(lines), { ...site0, out });
  return { out, lines, ok };
}
function builtSeries(): Promise<{ out: string; lines: string[]; ok: boolean }> {
  seriesSite ??= buildSeriesSite();
  return seriesSite;
}

// It builds the site of fixtures/series (esbuild and the engine): more than the default 5
// seconds on a CI runner.
test(
  "the site of fixtures/series: a site list and a bundle for each video, no tree/ or tree.json, drafts omitted",
  { timeout: 60_000 },
  async () => {
    await using _run = await videoRun(await nodeEngine());
    const { out, lines, ok } = await builtSeries();
    expect(ok).toBe(true);
    const { root, title, description, series, paths } = await listJson(out);
    // A repository that exports a series is a site of one series, with no series page.
    expect({ root, title, description }).toEqual({
      root: "series",
      title: "Series",
      description: "A series of two videos and a draft.",
    });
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
            views: ["video", "article", "slides"],
          },
          {
            id: "next-steps",
            title: "Next Steps",
            description: expect.any(String),
            chapters: expect.any(Number),
            views: ["video", "slides"],
          },
        ],
      },
    ]);
    expect(existsSync(path.join(out, "series"))).toBe(false);
    // The bundle of each video is in its folder, which the list names.
    expect(paths.videos.map((video) => [video.id, video.bundle])).toEqual([
      ["start-here", "start-here/"],
      ["next-steps", "next-steps/"],
    ]);
    const manifest = await manifestOf(out, "start-here");
    expect(manifest).toMatchObject({
      format: 2,
      id: "start-here",
      title: "Start Here",
      chapters: 1,
      preNarrators: ["aula/george"],
    });
    expect(manifest.aula).toMatch(/^\d+\.\d+\.\d+/);
    // The manifest names each other file of the folder, with its size and its SHA-256.
    const inFolder = (await fs.readdir(path.join(out, "start-here"), { recursive: true }))
      .map((file) => file.split(path.sep).join("/"))
      .filter((file) => statSync(path.join(out, "start-here", file)).isFile());
    const own = paths.videos[0]?.manifest ?? "";
    const pages = ["index.html", "article/index.html", "slides/index.html", own];
    expect(manifest.files.map((file) => file.path).toSorted()).toEqual(
      inFolder.filter((file) => !pages.includes(file)).toSorted(),
    );
    for (const file of manifest.files) {
      const bytes = await fs.readFile(path.join(out, "start-here", file.path));
      expect(file.bytes).toBe(bytes.length);
      expect(file.sha256).toBe(createHash("sha256").update(bytes).digest("hex"));
    }
    // The code is files in code/: each imports the provided packages of this build, and the entry
    // file maps to the files of the tree.
    expect(manifest.entry).toMatch(/^code\//);
    const entry = await fs.readFile(path.join(out, "start-here", manifest.entry), "utf8");
    expect(entry).not.toContain(PROVIDED_IMPORTS["@beff/aula"]);
    // It imports @beff/aula from a module of its own bundle, never from a path of the site.
    expect(entry).toMatch(/from "\.\/aula-provide-beff-aula-[0-9a-f]{8}\.js"/);
    expect(entry).not.toContain("assets/");
    const mapName = /^\/\/# sourceMappingURL=(.*)$/m.exec(entry)?.[1] ?? "";
    const map = await fs.readFile(path.join(out, "start-here", path.dirname(manifest.entry), mapName), "utf8");
    expect(map).toContain('"tree:start-here/index.ts"');
    // A chapter is a lazy part: a file of its own, not in the entry file. The bundle of a video
    // has its own chapters only.
    expect(map).not.toContain('"tree:start-here/a-dot-appears.ts"');
    const nextCode = (await manifestOf(out, "next-steps")).files.map((file) => file.path);
    const startCode = manifest.files.map((file) => file.path);
    expect(startCode.filter((file) => !nextCode.includes(file)).length).toBeGreaterThan(0);
    expect(nextCode.filter((file) => !startCode.includes(file)).length).toBeGreaterThan(0);
    expect(await mediaOf(out)).toEqual([]);
    // No file of a bundle at the site root.
    expect(existsSync(path.join(out, "code"))).toBe(false);
    expect(existsSync(path.join(out, "media"))).toBe(false);
    // The page loads the weight file from its host: the site has no copy.
    expect(await weightFiles(out)).toEqual([]);
    const html = await fs.readFile(path.join(out, "index.html"), "utf8");
    expect(html).toContain("<title>Series</title>");
    expect(pageDataOf(html)).toEqual({
      list: await listFile(out),
      weights: weightsAt(placeOf(aulaVoiceWeights())?.url),
      language: "en",
      voices: englishVoices(),
      host: STATIC,
    });
    expect(existsSync(path.join(out, COPIES))).toBe(false);
    expect(existsSync(path.join(out, "aula-npm"))).toBe(true);
    expect(existsSync(path.join(out, "assets"))).toBe(false);
    // The page names the service worker of isolation, which is at the site root.
    const worker = /"(isolation-[0-9a-f]{8}\.js)"/.exec(html)?.[1] ?? "";
    expect(await fs.readdir(out)).toContain(worker);
    expect(existsSync(path.join(out, "videos"))).toBe(false);
    expect(lines.some((line) => line.includes("skipping"))).toBe(false);
    expect(lines.at(-1)).toEqual(expect.stringMatching(/^.+: 2 videos, \d+ files, \d+ kB$/));
  },
);

test("every page of the site has aula's mark as its favicon, derived from its one source (#1532)", async () => {
  await using _run = await videoRun(await nodeEngine());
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
    await using _run = await videoRun(await nodeEngine());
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
    await buildSite(capabilities([]), { ...site0, out: baseFolder.path, base: "/videos/" });
    expect(await fs.readFile(path.join(baseFolder.path, "start-here/index.html"), "utf8")).toContain(
      '<base href="/videos/" />',
    );
  },
);

// The article of a video (#1261, #1281, #1283): the same app page at `<video>/article/`, with the
// title of the video and its base at the site root, written for each video whose theme leaves
// `page.article` on. It has no data file: the app reads the loaded video, as the player does.
test(
  "each video of fixtures/series has its article page, but the one whose theme turns it off; no video has an article.json",
  { timeout: 60_000 },
  async () => {
    await using _run = await videoRun(await nodeEngine());
    const { out } = await builtSeries();
    const html = await fs.readFile(path.join(out, "start-here/article/index.html"), "utf8");
    const template = new Window().document.createElement("template");
    template.innerHTML = html;
    const page = template.content;
    // The title of the video: the player adds the label of the view when it starts (#1943).
    expect(page.querySelector("title")?.textContent).toBe("Start Here");
    expect(page.querySelector('meta[property="og:title"]')?.getAttribute("content")).toBe("Start Here");
    // Its base is the site root, and it is the app: the same entry script as the root page.
    expect(page.querySelector("base")?.getAttribute("href")).toBe("../../");
    const script = /<script type="module"[^>]*src="([^"]+)"/;
    expect(html.match(script)?.[1]).toBe((await fs.readFile(path.join(out, "index.html"), "utf8")).match(script)?.[1]);
    // No article.json for any video (#1283): its text is in the loaded video.
    expect(existsSync(path.join(out, "start-here/article.json"))).toBe(false);
    expect(existsSync(path.join(out, "next-steps/article"))).toBe(false);
    expect(existsSync(path.join(out, "next-steps/article.json"))).toBe(false);
    // With a base path, the base of the article is the base path.
    await using baseFolder = await temp();
    await buildSite(capabilities([]), { ...site0, out: baseFolder.path, base: "/videos/" });
    expect(await fs.readFile(path.join(baseFolder.path, "start-here/article/index.html"), "utf8")).toContain(
      '<base href="/videos/" />',
    );
  },
);

// The Markdown of a video (#1941): the article view makes it in the browser, so the site has no
// file of it and no page links one. `llms.txt` at the root links the article page of each video
// that has one; the video whose theme turns its article off (next-steps) has no row.
test(
  "a site has no Markdown file and no alternate link, and llms.txt links the article of each video that has one",
  { timeout: 60_000 },
  async () => {
    await using _run = await videoRun(await nodeEngine());
    const { out } = await builtSeries();
    // The only Markdown files are the licenses of the player page.
    const files = await fs.readdir(out, { recursive: true });
    expect(files.filter((file) => file.endsWith(".md") && !file.startsWith("aula-npm/third-party-licenses"))).toEqual(
      [],
    );
    expect(await fs.readFile(path.join(out, "llms.txt"), "utf8")).toBe(
      "# Series\n\n- [Start Here](start-here/article/)\n",
    );
    for (const page of ["start-here/index.html", "start-here/article/index.html", "next-steps/index.html"]) {
      expect(await fs.readFile(path.join(out, page), "utf8")).not.toContain('rel="alternate"');
    }
  },
);

// The stills of the article (#1265) and the slides (#1262): the app draws and paints them in
// the browser, live, so no picture file is anywhere in the site; the slides page is the same
// app page at `<video>/slides/`, with the title of the slides view.
test(
  "the stills of a video: the site writes no picture file, as the app paints them; its slides page is written",
  { timeout: 60_000 },
  async () => {
    await using _run = await videoRun(await nodeEngine());
    await using repositoryFolder = await temp();
    const repository = repositoryFolder.path;
    await write(repository, { ...ROOT_FILES, ...chapterProject("solo", undefined, undefined, "") });
    await using outFolder = await temp();
    const out = outFolder.path;
    expect(await buildSite(capabilities([]), { folder: repository, out, base: null })).toBe(true);
    expect(existsSync(path.join(out, "solo", "article", "index.html"))).toBe(true);
    const pictures = (await fs.readdir(out, { recursive: true })).filter((file) => file.endsWith(".png"));
    expect(pictures).toEqual([]);
    const slidesHtml = await fs.readFile(path.join(out, "solo", "slides", "index.html"), "utf8");
    expect(slidesHtml).toContain("<title>Solo</title>");
    expect(videosOf(await listJson(out))).toEqual([
      {
        id: "solo",
        title: "Solo",
        description: "A square appears.",
        chapters: 1,
        views: ["video", "article", "slides"],
      },
    ]);
  },
);

// With `page.article: false` there is no article, and so no stills either (#1265); the slides
// stay. With `page.slides: false` there is no slides page (#1262): its URL is the host's 404.
test("page.article: false gives neither an article nor stills, but its slides stay", { timeout: 60_000 }, async () => {
  await using _run = await videoRun(await nodeEngine());
  await using repositoryFolder = await temp();
  const repository = repositoryFolder.path;
  await write(repository, { ...ROOT_FILES, ...chapterProject("solo", false, undefined, "") });
  await using outFolder = await temp();
  const out = outFolder.path;
  expect(await buildSite(capabilities([]), { folder: repository, out, base: null })).toBe(true);
  expect(existsSync(path.join(out, "solo", "article"))).toBe(false);
  expect(existsSync(path.join(out, "solo", "slides", "index.html"))).toBe(true);
});

test(
  "page.slides: false gives no slides page and no Slides view; a rerun removes an older slides page",
  { timeout: 60_000 },
  async () => {
    await using _run = await videoRun(await nodeEngine());
    await using repositoryFolder = await temp();
    const repository = repositoryFolder.path;
    await write(repository, { ...ROOT_FILES, ...chapterProject("solo", undefined, undefined, "") });
    await using outFolder = await temp();
    const out = outFolder.path;
    expect(await buildSite(capabilities([]), { folder: repository, out, base: null })).toBe(true);
    expect(existsSync(path.join(out, "solo", "slides", "index.html"))).toBe(true);
    await write(repository, { ...ROOT_FILES, ...chapterProject("solo", undefined, false, "") });
    expect(await buildSite(capabilities([]), { folder: repository, out, base: null })).toBe(true);
    expect(existsSync(path.join(out, "solo", "slides"))).toBe(false);
    expect(existsSync(path.join(out, "solo", "article", "index.html"))).toBe(true);
    expect(videosOf(await listJson(out))).toEqual([
      { id: "solo", title: "Solo", description: "A square appears.", chapters: 1, views: ["video", "article"] },
    ]);
  },
);

// The files that `aula build` in fixtures writes, which a static host serves (ADR 04). A path that is
// not a file of the site is 404 by the rule of the host: aula's part is the set of files. dev.test.ts
// checks the same site on `aula dev`.
test(
  "the site of fixtures: the list page, a page for each video, the site list, only the listed media files, and no other file",
  { timeout: 60_000 },
  async () => {
    await using _run = await videoRun(await nodeEngine());
    await using outFolder = await temp();
    const out = outFolder.path;
    expect(await buildSite(capabilities([]), { folder: FIXTURES, out, base: null })).toBe(true);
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
    const bundle = await listJson(out);
    const { root, title, series } = bundle;
    expect({ root, title }).toEqual({ root: "library", title: "Aula fixtures" });
    const startBundle = await manifestOf(out, "start-here");
    expect((await fs.readFile(path.join(out, "start-here", startBundle.entry), "utf8")).length).toBeGreaterThan(0);
    const media = await mediaOf(out);
    expect(series.find((one) => one.id === "series")?.videos).toContainEqual({
      id: "start-here",
      title: "Start Here",
      description: "A dot appears.",
      chapters: 1,
      views: ["video", "article", "slides"],
    });
    // The page of each series of the library (#1642), with the title of the series.
    for (const one of series) {
      const page = await fs.readFile(path.join(out, one.id, "index.html"), "utf8");
      expect(page).toContain(`<title>${one.title}</title>`);
      expect(page).toContain('<base href="../" />');
    }
    const videos = videosOf(bundle);
    // A draft is not in the site.
    expect(videos.map((video) => video.id)).not.toContain("wip");
    expect(existsSync(path.join(out, "wip"))).toBe(false);
    // The clip of an embed item, in the bundle of its video only, and a file of a package's kit
    // (#922).
    expect(media).toContain("embed-clip/clips/demo.mp4");
    expect(await mediaFile(out, "embed-clip", "embed-clip/clips/demo.mp4")).toMatch(
      /media\/embed-clip\/clips\/demo-[0-9a-f]{8}\.mp4$/,
    );
    expect(Object.keys(startBundle.media)).not.toContain("embed-clip/clips/demo.mp4");
    // The entry file has the code of the draft too: it names the parts of the draft, which the site
    // does not have.
    const wrong = (await wrongNames(out)).filter((one) => !/aula-entry-.* names .*\/code\/chunk-/.test(one));
    expect(wrong).toEqual([]);
    // The kit is linked from fixtures/node_modules to kit-logo/logo-kit: its files have their real
    // paths, one time each, in a sorted list (#1072).
    expect(media).toContain("kit-logo/logo-kit/brand/logo.svg");
    expect(media.filter((file) => file.startsWith("node_modules/logo-kit/"))).toEqual([]);
    expect(media).toEqual([...new Set(media)].toSorted());
    // Each media/ has the listed files and no other file: no source, no file of .git.
    const written = (await fs.readdir(out, { recursive: true }))
      .map((file) => file.split(path.sep).join("/"))
      .filter((file) => /^[^/]+\/media\//.test(file) && statSync(path.join(out, file)).isFile())
      .map((file) => file.slice(file.indexOf("/media/") + "/media/".length).replace(HASH, ""));
    expect([...new Set(written)].toSorted()).toEqual(media);
    // No file at a name that is not a video, a missing asset or a missing file.
    const missing = [
      "nothing/index.html",
      "nothing",
      "x.png",
      "aula-npm/assets/00000000/index.js",
      "isolation.jsx",
      "a/b/c",
    ];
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
  await using _run = await videoRun(await nodeEngine());
  await using repositoryFolder = await temp();
  const repository = repositoryFolder.path;
  await using outFolder = await temp();
  const out = outFolder.path;
  await write(repository, {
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
    "videos/99-unlisted/index.ts": emptyProject("unlisted", "Unlisted", false),
  });
  await buildSite(capabilities([]), { folder: path.join(repository, "videos"), out, base: "/aula/" });
  const bundle = await listJson(out);
  const { root: kind, title, series: listed } = bundle;
  const media = await mediaOf(out);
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
  expect(await fs.readFile(await mediaFile(out, "first", "02-basics/01-first/pictures/fig.png"), "utf8")).toBe(
    "png-data",
  );
  // Only the files that the code imports.
  expect(media).toEqual(["02-basics/01-first/pictures/fig.png"]);
  expect(await fs.readdir(path.join(out, "first/media/02-basics/01-first"))).toEqual(["pictures"]);
  const html = await fs.readFile(path.join(out, "index.html"), "utf8");
  expect(html).toContain('<base href="/aula/" />');
  expect(html).toContain("<title>My videos</title>");
  expect(playsVideo(html)).toBe(false);
});

// llms.txt of a library (#1642): the videos under the title of each series, as `##`; a series
// that exports a series lists them with no heading (the site of fixtures/series).
test("llms.txt of a library lists the videos under the title of each series", { timeout: 60_000 }, async () => {
  await using _run = await videoRun(await nodeEngine());
  await using repositoryFolder = await temp();
  const repository = repositoryFolder.path;
  await write(repository, {
    ...ROOT_FILES,
    "index.ts": library("lib", "Library", [
      ["first", "First series", ["a", "b"]],
      ["second", "Second series", ["c"]],
    ]),
    "a/index.ts": emptyProject("a", "A", false),
    "b/index.ts": emptyProject("b", "B", false),
    "c/index.ts": emptyProject("c", "C", false),
  });
  await using outFolder = await temp();
  const out = outFolder.path;
  expect(await buildSite(capabilities([]), { folder: repository, out, base: null })).toBe(true);
  expect(await fs.readFile(path.join(out, "llms.txt"), "utf8")).toBe(
    "# Library\n\n## First series\n\n- [A](a/article/)\n- [B](b/article/)\n\n## Second series\n\n- [C](c/article/)\n",
  );
  expect(existsSync(path.join(out, "first/index.html"))).toBe(true);
  expect(existsSync(path.join(out, "second/index.html"))).toBe(true);
});

// A repository that exports a series has its series page at the site root (#1642): the site has
// no separate series page.
test("a repository that exports a series has no separate series page; a rerun as a library writes them, and a rerun as a series removes them", async () => {
  await using _run = await videoRun(await nodeEngine());
  await using repositoryFolder = await temp();
  const repository = repositoryFolder.path;
  await write(repository, {
    ...ROOT_FILES,
    "index.ts": seriesModule("s", "S", ["a"], ""),
    "a/index.ts": emptyProject("a", "A", false),
  });
  await using outFolder = await temp();
  const out = outFolder.path;
  expect(await buildSite(capabilities([]), { folder: repository, out, base: null })).toBe(true);
  expect(existsSync(path.join(out, "s"))).toBe(false);
  await write(repository, { "index.ts": library("lib", "L", [["s", "S", ["a"]]]) });
  expect(await buildSite(capabilities([]), { folder: repository, out, base: null })).toBe(true);
  expect(await fs.readFile(path.join(out, "s/index.html"), "utf8")).toContain("<title>S</title>");
  await write(repository, { "index.ts": seriesModule("s", "S", ["a"], "") });
  expect(await buildSite(capabilities([]), { folder: repository, out, base: null })).toBe(true);
  expect(existsSync(path.join(out, "s"))).toBe(false);
  expect(existsSync(path.join(out, "a/index.html"))).toBe(true);
});

test("two videos with one id are an error that names both titles", async () => {
  await using _run = await videoRun(await nodeEngine());
  await using repositoryFolder = await temp();
  const repository = repositoryFolder.path;
  await using outFolder = await temp();
  await write(repository, {
    ...ROOT_FILES,
    "index.ts": seriesModule("s", "S", ["a", "b"], ""),
    "a/index.ts": emptyProject("same", "Alpha", false),
    "b/index.ts": emptyProject("same", "Beta", false),
  });
  await expect(buildSite(capabilities([]), { folder: repository, out: outFolder.path, base: null })).rejects.toThrow(
    'two parts of the site have the id "same": the video "Alpha" and the video "Beta"',
  );
});

test("draft: true videos stay out of the site list", async () => {
  await using _run = await videoRun(await nodeEngine());
  await using repositoryFolder = await temp();
  const repository = repositoryFolder.path;
  await using outFolder = await temp();
  const out = outFolder.path;
  const lines: string[] = [];
  await write(repository, {
    ...ROOT_FILES,
    "index.ts": seriesModule("s", "T", ["01-done", "02-wip"], ""),
    "01-done/index.ts": emptyProject("done", "Done", false),
    "02-wip/index.ts": emptyProject("wip", "WIP", true),
  });
  await buildSite(capabilities(lines), { folder: repository, out, base: null });
  expect(lines.some((line) => line.includes("skipping"))).toBe(false);
  expect(videosOf(await listJson(out))).toEqual([
    { id: "done", title: "Done", description: null, chapters: 0, views: ["video", "article", "slides"] },
  ]);
  expect(existsSync(path.join(out, "wip"))).toBe(false);
});

test("a video with a chapter that throws: no site is written, the error prints, and the site fails", async () => {
  await using _run = await videoRun(await nodeEngine());
  await using repositoryFolder = await temp();
  const repository = repositoryFolder.path;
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
  await write(repository, {
    ...ROOT_FILES,
    "index.ts": seriesModule("s", "T", ["01-good", "02-broken"], ""),
    ...chapterProject("good", undefined, undefined, "01-good/"),
    "02-broken/index.ts": broken,
    "02-broken/chapter.ts": brokenChapter,
  });
  expect(await buildSite(capabilities([], errs), { folder: repository, out, base: null })).toBe(false);
  expect(errs.join("\n")).toContain("video broken, chapter 1: halfEditedSymbol is not defined");
  expect(await fs.readdir(out)).toEqual([]);
});

test(
  "aula build stops on a chapter that an import statement brings in (chapter-static-import)",
  { timeout: 120_000 },
  async () => {
    await using _run = await videoRun(await nodeEngine());
    await using outFolder = await temp();
    const out = path.join(outFolder.path, "site");
    const folder = fileURLToPath(new URL("fixtures/static-chapter", import.meta.url));
    const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
    const ran = spawnSync("node", [cli, "build", out], { cwd: folder, encoding: "utf8" });
    expect(ran.status).toBe(1);
    expect(`${ran.stdout}${ran.stderr}`).toContain("error[chapter-static-import]");
    expect(existsSync(out)).toBe(false);
  },
);

test("aula build runs aula check first: a check error means no site and exit 1", { timeout: 120_000 }, async () => {
  await using _run = await videoRun(await nodeEngine());
  await using repositoryFolder = await temp();
  const repository = repositoryFolder.path;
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
  await write(repository, { ...aulaJson(undefined, true), "index.ts": strict, "chapter.ts": strictChapter });
  const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
  const ran = spawnSync("node", [cli, "build", out], { cwd: repository, encoding: "utf8" });
  expect(ran.status).toBe(1);
  expect(ran.stdout).toContain("error[strict-warning]: a warning that is an error here");
  expect(existsSync(out)).toBe(false);
});

test("only drafts: skip lines and no site files, --include-drafts keeps them", async () => {
  await using _run = await videoRun(await nodeEngine());
  await using repositoryFolder = await temp();
  const repository = repositoryFolder.path;
  await using outFolder = await temp();
  const out = outFolder.path;
  const lines: string[] = [];
  await write(repository, { ...ROOT_FILES, "index.ts": emptyProject("wip", "WIP", true) });
  expect(await buildSite(capabilities(lines), { folder: repository, out, base: null })).toBe(true);
  expect(lines).toEqual([]);
  expect((await fs.readdir(out)).filter((name) => /^site-[0-9a-f]+\.json$/.test(name))).toEqual([]);
  const kept: string[] = [];
  expect(await buildSite(capabilities(kept), { folder: repository, out, base: null, includeDrafts: true })).toBe(true);
  expect(kept.some((line) => line.includes("skipping"))).toBe(false);
  expect(videosOf(await listJson(out))).toEqual([
    { id: "wip", title: "WIP", description: null, chapters: 0, views: ["video", "article", "slides"] },
  ]);
});

test("a second run replaces the files of the first", async () => {
  await using _run = await videoRun(await nodeEngine());
  await using repositoryFolder = await temp();
  const repository = repositoryFolder.path;
  await using outFolder = await temp();
  const out = outFolder.path;
  await write(repository, {
    ...ROOT_FILES,
    "index.ts": seriesModule("s", "T", ["a", "b"], ""),
    "a/index.ts": emptyProject("a", "A", false),
    "b/index.ts": `import old from "./pictures/old.png";\nexport const picture = old;\n${emptyProject("b", "B", false)}`,
    "b/pictures/old.png": "old",
  });
  await buildSite(capabilities([]), { folder: repository, out, base: null });
  expect(await mediaOf(out)).toEqual(["b/pictures/old.png"]);
  await fs.rm(path.join(repository, "b"), { recursive: true });
  await write(repository, { ...ROOT_FILES, "index.ts": seriesModule("s", "T", ["a"], "") });
  await buildSite(capabilities([]), { folder: repository, out, base: null });
  const parsed = await listJson(out);
  expect(videosOf(parsed)).toEqual([
    { id: "a", title: "A", description: null, chapters: 0, views: ["video", "article", "slides"] },
  ]);
  expect(await mediaOf(out)).toEqual([]);
  expect(existsSync(path.join(out, "a/media"))).toBe(false);
  expect(existsSync(path.join(out, "a/index.html"))).toBe(true);
  expect(existsSync(path.join(out, "b"))).toBe(false);
});

/** `name` with `/` between its parts. */
const slash = (name: string): string => name.split(path.sep).join("/");

/** Each file under `out`, as a path from it with `/`, and each folder that is empty. */
async function filesIn(out: string): Promise<{ files: string[]; empty: string[] }> {
  const entries = await fs.readdir(out, { recursive: true });
  const at = (name: string) => path.join(out, name);
  return {
    files: entries
      .filter((name) => statSync(at(name)).isFile())
      .map(slash)
      .toSorted(),
    empty: entries.filter((name) => statSync(at(name)).isDirectory() && readdirSync(at(name)).length === 0).map(slash),
  };
}

test("a second run into the same folder leaves only the files that it wrote, and no empty folder", async () => {
  await using _run = await videoRun(await nodeEngine());
  await using repositoryFolder = await temp();
  const repository = repositoryFolder.path;
  await using outFolder = await temp();
  const out = outFolder.path;
  await write(repository, {
    ...ROOT_FILES,
    "index.ts": seriesModule("s", "T", ["a", "b"], ""),
    "a/index.ts": emptyProject("a", "A", false),
    "b/index.ts": `import old from "./pictures/old.png";\nexport const picture = old;\n${emptyProject("b", "B", false)}`,
    "b/pictures/old.png": "old",
  });
  await buildSite(capabilities([]), { folder: repository, out, base: null });
  const first = await filesIn(out);
  expect(first.files).toEqual([await listFile(out), ...(await listJson(out)).files].toSorted());
  expect(first.files).toContain("b/index.html");
  expect(first.files.some((file) => /^b\/media\/b\/pictures\/old-[0-9a-f]{8}\.png$/.test(file))).toBe(true);
  await fs.rm(path.join(repository, "b"), { recursive: true });
  await write(repository, { ...ROOT_FILES, "index.ts": seriesModule("s", "T", ["a"], "") });
  await buildSite(capabilities([]), { folder: repository, out, base: null });
  const second = await filesIn(out);
  expect(second.files).toEqual([await listFile(out), ...(await listJson(out)).files].toSorted());
  expect(second.empty).toEqual([]);
  expect(first.files.filter((file) => !second.files.includes(file))).toContain("b/index.html");
});

test("each name in a site has the hash of the bytes of its file: the same on each run, and new after a change", async () => {
  await using _run = await videoRun(await nodeEngine());
  await using repositoryFolder = await temp();
  const repository = repositoryFolder.path;
  await using outFolder = await temp();
  const out = outFolder.path;
  const picture = 'import logo from "../logo.svg";\nexport const picture = logo;\n';
  const module = (id: string): string => `${picture}${chapterProject(id, undefined, undefined, "")["index.ts"] ?? ""}`;
  await write(repository, {
    ...ROOT_FILES,
    "index.ts": seriesModule("s", "T", ["a", "b"], ""),
    "logo.svg": '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>',
    ...chapterProject("a", undefined, undefined, "a/"),
    ...chapterProject("b", undefined, undefined, "b/"),
    "a/index.ts": module("a"),
    "b/index.ts": module("b"),
  });
  await buildSite(capabilities([]), { folder: repository, out, base: null });
  expect(await wrongNames(out)).toEqual([]);
  const first = (await filesIn(out)).files;
  // The two videos have the picture, a chapter, the packages of the player and the shared code.
  expect(first.filter((file) => /^a\/media\/logo-[0-9a-f]{8}\.svg$/.test(file))).toHaveLength(1);
  for (const name of ["aula-entry", "aula-provide-beff-aula", "chunk"]) {
    expect(first.some((file) => file.replace(HASH, "") === `b/code/${name}.js`)).toBe(true);
  }
  await using againFolder = await temp();
  await buildSite(capabilities([]), { folder: repository, out: againFolder.path, base: null });
  expect((await filesIn(againFolder.path)).files).toEqual(first);

  // A new picture has a new name, and so have the manifest and the list that name it. The code,
  // which has the path of the picture in the repository, keeps its names.
  await write(repository, { "logo.svg": '<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"/>' });
  const caps = capabilities([]);
  await buildSite(caps, { folder: repository, out, base: null });
  expect(await wrongNames(out)).toEqual([]);
  const second = (await filesIn(out)).files;
  const gone = first.filter((file) => !second.includes(file)).map((file) => file.replace(HASH, ""));
  expect(gone).toEqual(
    ["a/aula-bundle.json", "a/media/logo.svg", "b/aula-bundle.json", "b/media/logo.svg", "site.json"].toSorted(),
  );
});

test("a site list in the output folder that lists no files is an error, before the old site goes", async () => {
  await using _run = await videoRun(await nodeEngine());
  await using repositoryFolder = await temp();
  const repository = repositoryFolder.path;
  await using outFolder = await temp();
  const out = outFolder.path;
  await write(repository, { ...ROOT_FILES, "index.ts": emptyProject("a", "A", false) });
  await write(out, {
    "site-deadbeef.json": JSON.stringify({ _tag: "Right", right: { videos: [{ id: "old-one" }] } }),
    "old-one/index.html": "old page",
  });
  await expect(buildSite(capabilities([]), { folder: repository, out, base: null })).rejects.toThrow(
    /does not list its files/,
  );
  expect(existsSync(path.join(out, "old-one/index.html"))).toBe(true);
});

test(
  "--copy-cdn: the site has the files of the default aula voice and the stems of each bed, and the page loads them from there",
  { timeout: 60_000 },
  async () => {
    await using _run = await videoRun(await nodeEngine());
    await using repositoryFolder = await temp();
    const repository = repositoryFolder.path;
    await using outFolder = await temp();
    const out = outFolder.path;
    await write(repository, {
      ...ROOT_FILES,
      "index.ts": seriesModule("s", "T", ["a", "b", "c", "d"], ""),
      "a/index.ts": music("a", "a"),
      "b/index.ts": music("b", "b"),
      "c/index.ts": emptyProject("c", "C", false),
      "d/index.ts": music("d", "d").replace("title:", "draft: true, title:"),
    });
    const lines: string[] = [];
    await buildSite(capabilities(lines), { folder: repository, out, base: "/videos/", copyCdn: true });
    const pinned = [
      aulaVoiceWeights(),
      ...pickBed(tested, "major-125", "a").files,
      ...pickBed(tested, "major-125", "b").files,
    ];
    const files = pinned.map(copyOf);
    const kept = (await fs.readdir(path.join(out, COPIES), { recursive: true }))
      .filter((name) => statSync(path.join(out, COPIES, name)).isFile())
      .map((name) => `${COPIES}/${name}`);
    expect(kept.toSorted()).toEqual([...new Set(files)].toSorted());
    // Each copy has the bytes of the file on its host (here: its place there).
    for (const file of pinned) {
      expect(await fs.readFile(path.join(out, copyOf(file)), "utf8")).toBe(placeOf(file)?.path);
    }
    // The draft's bed is not in the site.
    for (const stem of pickBed(tested, "major-125", "d").files.filter((file) => !files.includes(copyOf(file))))
      expect(existsSync(path.join(out, copyOf(stem)))).toBe(false);
    for (const page of ["index.html", "a/index.html"]) {
      expect(pageDataOf(await fs.readFile(path.join(out, page), "utf8"))).toEqual({
        list: LIST,
        weights: weightsAt(copyOf(aulaVoiceWeights())),
        language: "en",
        voices: ["aula/george"],
        host: STATIC,
      });
    }
    expect(lines.at(-1)).toMatch(new RegExp(`: 3 videos, ${String(new Set(files).size)} files, `));

    // A run with no --copy-cdn removes the copies, and the page loads the files from the hosts.
    await buildSite(capabilities([]), { folder: repository, out, base: null });
    expect(existsSync(path.join(out, COPIES))).toBe(false);
    expect(pageDataOf(await fs.readFile(path.join(out, "index.html"), "utf8"))).toEqual({
      list: LIST,
      weights: weightsAt(placeOf(aulaVoiceWeights())?.url),
      language: "en",
      voices: englishVoices(),
      host: STATIC,
    });
  },
);

test("--copy-cdn copies the Phonon files of the voices of bundle.voices, and the dialog lists only those (#1560)", async () => {
  await using _run = await videoRun(await nodeEngine());
  await using repositoryFolder = await temp();
  const repository = repositoryFolder.path;
  await using outFolder = await temp();
  const out = outFolder.path;
  await write(repository, {
    ...aulaJson({ voices: ["phonon/maeve", "phonon/hugh"] }),
    "index.ts": seriesModule(
      "s",
      "T",
      ["a", "b"],
      ' theme: { narration: { narrator: "phonon/hugh", preNarrators: ["phonon/hugh", "phonon/maeve", "cloud-custom/name"] } },',
    ),
    "a/index.ts": emptyProject("a", "A", false).replace(
      "title:",
      'theme: { narration: { narrator: "phonon/maeve" } }, title:',
    ),
    "b/index.ts": emptyProject("b", "B", false),
  });
  await buildSite(capabilities([]), { folder: repository, out, base: null, copyCdn: true });
  expect(await manifestOf(out, "a")).toMatchObject({
    narrator: "phonon/maeve",
    preNarrators: ["phonon/hugh", "phonon/maeve", "cloud-custom/name"],
  });
  const files = [
    aulaVoiceWeights(),
    ...catalogVoice(catalogNow(), "phonon/maeve").files,
    ...catalogVoice(catalogNow(), "phonon/hugh").files,
  ].map(copyOf);
  for (const file of files) expect(existsSync(path.join(out, file))).toBe(true);
  expect(pageDataOf(await fs.readFile(path.join(out, "index.html"), "utf8"))).toMatchObject({
    voices: englishVoices().filter((voice) => ["aula/george", "phonon/maeve", "phonon/hugh"].includes(voice)),
  });
  // `"all"` bundles every voice.
  await write(repository, aulaJson({ voices: "all" }));
  await buildSite(capabilities([]), { folder: repository, out, base: null, copyCdn: true });
  const freya = catalogVoice(catalogNow(), "phonon/freya").files[0];
  if (freya == null) throw new Error("phonon/freya has no file");
  expect(existsSync(path.join(out, copyOf(freya)))).toBe(true);
});

test("--copy-cdn stops at a voice of a video that bundle.voices does not have; with no --copy-cdn, bundle does nothing (#1560)", async () => {
  await using _run = await videoRun(await nodeEngine());
  await using repositoryFolder = await temp();
  const repository = repositoryFolder.path;
  await using outFolder = await temp();
  const out = outFolder.path;
  await write(repository, {
    ...aulaJson({ voices: ["phonon/maeve"] }),
    "index.ts": seriesModule("s", "T", ["intro"], ""),
    "intro/index.ts": emptyProject("intro", "A", false).replace(
      "title:",
      'theme: { narration: { narrator: "phonon/hugh" } }, title:',
    ),
  });
  await expect(buildSite(capabilities([]), { folder: repository, out, base: null, copyCdn: true })).rejects.toThrow(
    'video "intro" starts with "phonon/hugh", but the site bundles only the voices in bundle.voices of aula.json, and "phonon/hugh" is not there',
  );
  expect(existsSync(path.join(out, "index.html"))).toBe(false);
  // A repository with no bundle field bundles only the aula voice.
  await write(repository, {
    "aula.json": JSON.stringify({ entry: "./index.ts", theme: "./theme.ts", language: "en" }),
  });
  await expect(buildSite(capabilities([]), { folder: repository, out, base: null, copyCdn: true })).rejects.toThrow(
    /video "intro" starts with "phonon\/hugh"/,
  );
  await buildSite(capabilities([]), { folder: repository, out, base: null });
  expect(existsSync(path.join(out, COPIES))).toBe(false);
  expect(pageDataOf(await fs.readFile(path.join(out, "index.html"), "utf8"))).toMatchObject({
    voices: englishVoices(),
  });
});

test("a folder with no aula.json, a missing folder and an output inside the folder stop the command", async () => {
  await using _run = await videoRun(await nodeEngine());
  await using repositoryFolder = await temp();
  const repository = repositoryFolder.path;
  await write(repository, { "notes.md": "# Notes\n", "a/index.ts": emptyProject("a", "A", false) });
  await using outFolder = await temp();
  const out = outFolder.path;
  const options = { base: null };
  await expect(buildSite(capabilities([]), { ...options, folder: repository, out })).rejects.toThrow(
    `no aula.json in ${repository}`,
  );
  await expect(
    buildSite(capabilities([]), { ...options, folder: path.join(repository, "none"), out }),
  ).rejects.toThrowError(/is not a folder/);
  await expect(
    buildSite(capabilities([]), { ...options, folder: repository, out: path.join(repository, "out") }),
  ).rejects.toThrowError(/hold each other/);
});

test("the title and the base path go into the page, escaped", { timeout: 60_000 }, async () => {
  await using _run = await videoRun(await nodeEngine());
  await using repositoryFolder = await temp();
  const repository = repositoryFolder.path;
  await using outFolder = await temp();
  const out = outFolder.path;
  await write(repository, {
    ...ROOT_FILES,
    "index.ts": seriesModule("s", 'A & "B" <c>', ["intro"], ""),
    "intro/index.ts": emptyProject("intro", "A & B", false),
  });
  expect(await buildSite(capabilities([]), { folder: repository, out, base: "/a/" })).toBe(true);
  const index = await fs.readFile(path.join(out, "index.html"), "utf8");
  expect(index).toContain('<head>\n    <base href="/a/" />');
  expect(index).toContain("<title>A &amp; &quot;B&quot; &lt;c&gt;</title>\n");
  const player = await fs.readFile(path.join(out, "intro", "index.html"), "utf8");
  expect(player).toContain('<html data-aula-video lang="en">');
  expect(player).toContain('<title>A &amp; B</title>\n    <meta property="og:title" content="A &amp; B" />\n');
  expect(player).not.toContain('rel="alternate"');
});

test("a site with music beds has no stems: the page loads them from their host", async () => {
  await using _run = await videoRun(await nodeEngine());
  await using repositoryFolder = await temp();
  const repository = repositoryFolder.path;
  await using outFolder = await temp();
  const out = outFolder.path;
  await write(repository, {
    ...ROOT_FILES,
    "index.ts": seriesModule("s", "Music", ["01-a", "02-b"], ""),
    "01-a/index.ts": music("a", "video-22"),
    "02-b/index.ts": music("b", "video-23"),
  });
  expect(await buildSite(capabilities([]), { folder: repository, out, base: null })).toBe(true);
  expect((await fs.readdir(out, { recursive: true })).filter((name) => name.endsWith(".wav"))).toEqual([]);
});

const PROJECT_FONTS = fileURLToPath(new URL("../../../fixtures/video-fonts", import.meta.url));

test("the site of fixtures/video-fonts has its four font files in the media/ of its bundle", async () => {
  await using _run = await videoRun(await nodeEngine());
  // A repository of the one video: its files and the packages of fixtures/, linked.
  await using repositoryFolder = await temp();
  const repository = repositoryFolder.path;
  await write(repository, ROOT_FILES);
  for (const name of await fs.readdir(PROJECT_FONTS)) {
    await fs.symlink(path.join(PROJECT_FONTS, name), path.join(repository, name));
  }
  await fs.symlink(path.join(PROJECT_FONTS, "../node_modules"), path.join(repository, "node_modules"));
  await using outFolder = await temp();
  const out = outFolder.path;
  expect(await buildSite(capabilities([]), { folder: repository, out, base: null })).toBe(true);
  const fonts = [
    "fonts/NotoSansMono-Regular.ttf",
    "fonts/NotoSerif-Bold.ttf",
    "fonts/NotoSerif-Italic.ttf",
    "fonts/NotoSerif-Regular.ttf",
  ];
  expect(await mediaOf(out)).toEqual(fonts);
  const id = (await listJson(out)).paths.videos[0]?.id ?? "";
  for (const file of fonts) {
    expect(await fs.readFile(await mediaFile(out, id, file))).toEqual(
      await fs.readFile(path.join(PROJECT_FONTS, file)),
    );
  }
  // The license text is not a font file: it stays out.
  expect((await fs.readdir(path.join(out, id, "media/fonts"))).filter((file) => file.endsWith(".txt"))).toEqual([]);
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

// A kit ships its files (#922). Each file has one name: its real path from the repository, after the
// links (#1072). The series fixtures/kit-logo gives the kit's card and font to its videos, and its
// kit logo-kit is a link from fixtures/node_modules to kit-logo/logo-kit, a folder in the repository.
test(
  "the site of fixtures/kit-logo has each file of its linked kit one time, at the name that aula check gives it",
  { timeout: 120_000 },
  async () => {
    await using _run = await videoRun(await nodeEngine());
    await using outFolder = await temp();
    const out = outFolder.path;
    const folder = fileURLToPath(new URL("../../../fixtures/kit-logo", import.meta.url));
    // One capabilities bag for the runs and the check: they share the bundle of the repository.
    const caps = capabilities([]);
    expect(await buildSite(caps, { folder, out, base: null })).toBe(true);
    // The files that the code imports: not the logo of talk/brand/, which no module imports.
    const media = await mediaOf(out);
    expect(media).toEqual([
      "logo-kit/brand/logo.svg",
      "logo-kit/fonts/NotoSansMono-Regular.ttf",
      "own-logo/brand/logo.svg",
    ]);
    const written = [...(await siteBytes(out))].flatMap(([file, bytes]) =>
      /^[^/]+\/media\//.test(file) ? [{ file: file.slice(file.indexOf("/media/") + 7).replace(HASH, ""), bytes }] : [],
    );
    expect([...new Set(written.map(({ file }) => file))].toSorted()).toEqual(media);
    for (const { file, bytes } of written) expect(bytes).toEqual(await fs.readFile(path.join(folder, file)));

    // `aula check` in the folder: the host names each file that the videos read.
    const resolved = await withRepository(
      caps,
      folder,
      folder,
      false,
      { rules: true, folderLabel: folder },
      async (built) => ({
        _tag: "Right" as const,
        right: built,
      }),
    );
    if (resolved._tag === "Left") throw new Error(resolved.left.map((d) => d.message).join("\n"));
    const disk = resolved.right.host;
    const asked = new Set<string>();
    const reading: Host = {
      ...disk,
      media: (file) => {
        asked.add(file);
        return disk.media?.(file);
      },
    };
    for (const lazy of resolved.right.workspace.videos) {
      const video = await resolveChapters(lazy);
      narrationScript(tested, video, texts(video, reading)).forEach((cues, index) => {
        const drawn = renderChapter(video, index, {
          host: reading,
          narration: estimateNarration(tested, cues, "en"),
          voice: "aula/george",
        });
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
    expect(await buildSite(caps, { folder, out: againFolder.path, base: null })).toBe(true);
    expect(await siteBytes(againFolder.path)).toEqual(await siteBytes(out));
  },
);

/** A video that imports the linked kit `kit`. */
const kitVideo = (id: string): string =>
  `import { AulaVideo, m, say } from "@beff/aula";\nimport { logo } from "kit";\nexport default AulaVideo({ thumbnail: () => import("./thumbnail.ts"), id: "${id}", music: false, title: say\`Video\`, storyboard: String(logo !== undefined), chapters: [] });\n`;

// A `file:` kit in the repository, which 2 videos of a series use: node_modules/kit is a link to ./kit.
test("a linked kit that 2 videos use: each file of the kit has one path in the media/ of each bundle", async () => {
  await using _run = await videoRun(await nodeEngine());
  await using repositoryFolder = await temp();
  const repository = repositoryFolder.path;
  await using outFolder = await temp();
  const out = outFolder.path;
  await write(repository, {
    "package.json": JSON.stringify({ name: "videos", private: true, dependencies: { kit: "file:./kit" } }),
    "kit/package.json": JSON.stringify({ name: "kit", private: true, type: "module", exports: "./index.ts" }),
    "kit/index.ts": `import logo from "./brand/logo.svg";\nexport { logo };\n`,
    "kit/brand/logo.svg": '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>',
    "one/index.ts": kitVideo("one"),
    "two/index.ts": kitVideo("two"),
    ...ROOT_FILES,
    "index.ts": `import { AulaSeries } from "@beff/aula";\nimport one from "./one/index.ts";\nimport two from "./two/index.ts";\nexport default AulaSeries({ id: "kits", title: "Kits", videos: [one, two] });\n`,
  });
  await fs.mkdir(path.join(repository, "node_modules"));
  await fs.symlink("../kit", path.join(repository, "node_modules", "kit"));
  expect(await buildSite(capabilities([]), { folder: repository, out, base: null })).toBe(true);
  const bundle = await listJson(out);
  expect(videosOf(bundle).map((each) => each.id)).toEqual(["one", "two"]);
  expect(await mediaOf(out)).toEqual(["kit/brand/logo.svg"]);
  const written = [...(await siteBytes(out)).keys()].filter((file) => file.includes("/media/"));
  expect(written.map((file) => file.replace(HASH, ""))).toEqual([
    "one/media/kit/brand/logo.svg",
    "two/media/kit/brand/logo.svg",
  ]);
});

// A video is a series of one (#1072): a repository that exports a video and a repository that is a
// series of that one video go through the same code path, so their sites have the same site list
// shape, the same videos and the same media.
test("a repository that exports a video and a repository that is a series of that video give the same site list shape and media", async () => {
  await using _run = await videoRun(await nodeEngine());
  const video = `import { AulaVideo, m, say } from "@beff/aula";\nimport a from "./pictures/a.svg";\nexport const picture = a;\nexport default AulaVideo({ thumbnail: () => import("./thumbnail.ts"), id: "solo", music: false, title: say\`Solo\`, chapters: [] });\n`;
  const picture = '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>';
  await using videoRepository = await temp();
  await write(videoRepository.path, { ...ROOT_FILES, "index.ts": video, "pictures/a.svg": picture });
  await using seriesRepository = await temp();
  await write(seriesRepository.path, {
    "video.ts": video,
    ...ROOT_FILES,
    "index.ts": `import { AulaSeries } from "@beff/aula";\nimport solo from "./video.ts";\nexport default AulaSeries({ id: "solos", title: "Solo", videos: [solo] });\n`,
    "pictures/a.svg": picture,
  });
  const sites = [];
  for (const repository of [videoRepository.path, seriesRepository.path]) {
    await using outFolder = await temp();
    expect(await buildSite(capabilities([]), { folder: repository, out: outFolder.path, base: null })).toBe(true);
    const json: SiteListJson = JSON.parse(
      await fs.readFile(path.join(outFolder.path, await listFile(outFolder.path)), "utf8"),
    );
    // The files of the code have the hashes of their code, which differs, and so do the manifest
    // that names them and the site list.
    const files = (await fs.readdir(outFolder.path, { recursive: true }))
      .map((file) => file.split(path.sep).join("/"))
      .filter((file) => !/^(assets\/|[^/]+\/code\/|[^/]+\/aula-bundle-|site-)/.test(file))
      .filter((file) => statSync(path.join(outFolder.path, file)).isFile())
      .toSorted();
    sites.push({
      json,
      files,
      media: await mediaOf(outFolder.path),
      index: await fs.readFile(path.join(outFolder.path, "index.html"), "utf8"),
    });
  }
  const [one, ofOne] = sites;
  if (one?.json._tag !== "Right" || ofOne?.json._tag !== "Right") throw new Error("a site has diagnostics");
  // A description that a repository does not give is null or out of the JSON: the same to the app.
  expect(withDescription(ofOne.json.right)).toEqual(withDescription(one.json.right));
  expect(videosOf(ofOne.json.right)).toEqual(videosOf(one.json.right));
  expect(videosOf(one.json.right)).toEqual([
    { id: "solo", title: "Solo", description: null, chapters: 0, views: ["video", "article", "slides"] },
  ]);
  expect([one.json.right.root, ofOne.json.right.root]).toEqual(["video", "series"]);
  expect(ofOne.json.right.title).toBe(one.json.right.title);
  expect(ofOne.media).toEqual(one.media);
  expect(one.media).toEqual(["pictures/a.svg"]);
  expect(ofOne.files).toEqual(one.files);
  // The site root of a repository that exports a video plays the video; the site root of a repository that exports a series is the page of the series.
  expect(playsVideo(one.index)).toBe(true);
  expect(playsVideo(ofOne.index)).toBe(false);
});

test("each file of the built page, and each kind of media file, has a content type", async () => {
  await using _run = await videoRun(await nodeEngine());
  const page = fileURLToPath(new URL("../web/site/", import.meta.url));
  const files = (await fs.readdir(page, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(page, path.join(entry.parentPath, entry.name)).split(path.sep).join("/"));
  expect(files.length).toBeGreaterThan(0);
  // One video, whose code imports a file of each kind.
  const video = {
    id: "a",
    title: "A",
    series: "a",
    article: false,
    slides: false,
    language: "en" as const,
    narrator: "aula/george",
    preNarrators: ["aula/george"],
    file: "a.ts",
    chapters: [],
  };
  const source = {
    root: "video" as const,
    title: "A",
    language: "en" as const,
    descriptionPresent: false,
    series: [{ id: "a", title: "A", descriptionPresent: false }],
  };
  const media = [...ASSET_EXTENSIONS.map((extension) => `a.${extension}`), "a.JPG"];
  const index = await fs.readFile(path.join(page, "index.html"), "utf8");
  const listed = getEngine(tested).site.siteFiles([video], source, index, files, {
    code: {
      entry: "a-AAAAAAAA.js",
      files: [{ path: "a-AAAAAAAA.js", imports: [], inputs: media, code: "", map: "{}" }],
      lazy: [],
      provided: [],
      media: media.map((file) => ({ path: file, bytes: new Uint8Array() })),
    },
    host: { tag: "static-host" },
    aula: "0.34.0",
    localAssets: false,
  }).files;
  // A weight file of the page (`.bin`) is plain bytes; every other file has its type.
  const untyped = listed
    .filter((file) => file.contentType === "application/octet-stream")
    .map((file) => file.path)
    .filter((file) => !file.endsWith(".bin"));
  expect(untyped).toEqual([]);
  const typeOf = (file: string) => listed.find((one) => one.path.replace(HASH, "") === file)?.contentType;
  expect(typeOf("index.html")).toBe("text/html; charset=utf-8");
  expect(typeOf("a/media/a.mp4")).toBe("video/mp4");
  expect(typeOf("a/media/a.JPG")).toBe("image/jpeg");
});

/** The text of the `<title>` of the page `html`. */
const title = (html: string) => /<title>(.*)<\/title>/.exec(html)?.[1];

test(
  "a pt-BR and an es site (#1459, #1418, #1943): the lang of the repository, and the title of the video with no view label",
  { timeout: 60_000 },
  async () => {
    await using _run = await videoRun(await nodeEngine());
    for (const [repository, language] of [
      ["language-pt-br", "pt-BR"],
      ["language-es", "es"],
    ] as const) {
      await using outFolder = await temp();
      const out = outFolder.path;
      expect(await buildSite(capabilities([]), { folder: path.join(FIXTURES, repository), out, base: null })).toBe(
        true,
      );
      for (const page of ["index.html", `${repository}/article/index.html`]) {
        const html = await fs.readFile(path.join(out, page), "utf8");
        expect(html).toContain(`lang="${language}"`);
        expect(html).not.toContain("{{aula:");
      }
      // A host writes the title of the video; the player adds the label of the view.
      const video = await fs.readFile(path.join(out, repository, "index.html"), "utf8");
      const article = await fs.readFile(path.join(out, repository, "article", "index.html"), "utf8");
      expect(title(article)).toBe(title(video));
      expect(article).not.toContain(" · ");
    }
  },
);

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

/** A temporary repository of the fixture `two-columns`, with its theme, its package links and
 * `aula.json`. With `broken`, the chapter has an empty `say` (a check error). */
async function twoColumns(folder: string, broken: boolean): Promise<string> {
  const repository = path.join(folder, "repository");
  await fs.cp(path.join(ROOT, "fixtures/two-columns"), repository, { recursive: true });
  await fs.mkdir(path.join(repository, "node_modules/@beff"), { recursive: true });
  await fs.symlink(path.join(ROOT, "packages/aula"), path.join(repository, "node_modules/@beff/aula"));
  await fs.symlink(path.join(ROOT, "examples/example-kit"), path.join(repository, "node_modules/example-kit"));
  await fs.writeFile(
    path.join(repository, "aula.json"),
    JSON.stringify({ entry: "./index.ts", theme: "./theme.ts", language: "en" }),
  );
  await fs.writeFile(path.join(repository, "theme.ts"), "export default {};\n");
  if (broken) {
    const chapter = path.join(repository, "a-bank-in-two-columns.ts");
    const text = await fs.readFile(chapter, "utf8");
    const changed = text.replace("say`it owes deposits.`", "say``");
    if (changed === text) throw new Error("the chapter of two-columns has no say to empty");
    await fs.writeFile(chapter, changed);
  }
  return repository;
}

/** A WAV file of 16-bit mono PCM at 24 kHz: a tone of 60 ms for each character of `text`. */
function speechWav(text: string): Uint8Array<ArrayBuffer> {
  const rate = 24_000;
  const samples = Math.max(1, Math.round((rate * 60 * text.length) / 1000));
  const out = new Uint8Array(44 + samples * 2);
  const view = new DataView(out.buffer);
  const ascii = (at: number, word: string): void => {
    for (let i = 0; i < word.length; i++) out[at + i] = word.charCodeAt(i);
  };
  ascii(0, "RIFF");
  view.setUint32(4, 36 + samples * 2, true);
  ascii(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  ascii(36, "data");
  view.setUint32(40, samples * 2, true);
  for (let i = 0; i < samples; i++) {
    view.setInt16(44 + i * 2, Math.round(8000 * Math.sin((2 * Math.PI * 220 * i) / rate)), true);
  }
  return out;
}

/** A fake narration service of contract 1. */
function narration() {
  const calls: { method: string; path: string; body: string }[] = [];
  const http = async (
    url: string,
    init?:
      | {
          readonly headers?: Record<string, string> | null | undefined;
          readonly method?: "GET" | "POST" | "PUT" | null | undefined;
          readonly body?: Uint8Array<ArrayBuffer> | string | null | undefined;
        }
      | null
      | undefined,
  ): Promise<Response> => {
    const pathname = new URL(url).pathname;
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? init.body : "";
    calls.push({ method, path: pathname, body });
    if (method === "POST" && pathname === "/speech") {
      return new Response(speechWav(body), { headers: { "Content-Type": "audio/wav" } });
    }
    return new Response("not found", { status: 404 });
  };
  return { calls, http };
}

type BuildCaps =
  | AssetsCapability
  | ClockCapability
  | EnvCapability
  | FsCapability
  | HostedFilesCapability
  | HttpCapability
  | LogCapability
  | NarratorCapability
  | RunStorageCapability
  | SpawnCapability
  | TexCapability;

/** The capabilities of an `aula build` test with the cloud options. */
function commandCapabilities(
  work: string,
  service: { http: Http },
  lines: string[],
  errLines: string[],
): Capabilities<BuildCaps> {
  let tick = 0;
  const clock = {
    ...stillClock,
    now: () => {
      tick += 10;
      return tick;
    },
  };
  return Capabilities.create<BuildCaps>({
    ...tested,
    clock,
    env: { variables: {}, temp: work, cores: 4, freeMemory: () => Number.POSITIVE_INFINITY },
    fs: testFs,
    hostedFiles: (files) => Promise.resolve(files.map((file) => new TextEncoder().encode(file.path))),
    log: collectingLog(lines, errLines),
    narrator: oneNarrator(fakeNarrator(2400)),
    http: (url, init) => service.http(url, init),
    spawn: () => {
      throw new Error("site tests do not spawn");
    },
  });
}

/** Whether `bytes` start with the PNG signature. */
const isPng = (bytes: Uint8Array): boolean =>
  bytes.length >= 8 && bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71;

test("aula build with no cloud option writes the site and no PNG", { timeout: 120_000 }, async () => {
  await using _run = await videoRun(await nodeEngine());
  await using folder = await temp();
  const repository = await twoColumns(folder.path, false);
  const out = path.join(folder.path, "out");
  const caps = commandCapabilities(folder.path, narration(), [], []);
  expect(await runBuild(caps, folder.path, { folder: repository, out, base: null })).toBe(true);
  expect(existsSync(path.join(out, "index.html"))).toBe(true);
  const pngs = (await fs.readdir(out, { recursive: true })).filter((name) => name.endsWith(".png"));
  expect(pngs).toEqual([]);
  await expect(fs.access(path.join(folder.path, "aula-build.json"))).rejects.toThrow("ENOENT");
});

test(
  "aula build --json-metadata writes the metadata file and the snapshot, with no PNG",
  { timeout: 120_000 },
  async () => {
    await using _run = await videoRun(await nodeEngine());
    await using folder = await temp();
    const repository = await twoColumns(folder.path, false);
    const out = path.join(folder.path, "out");
    const metadataFile = path.join(folder.path, "aula-build.json");
    const caps = commandCapabilities(folder.path, narration(), [], []);
    expect(await runBuild(caps, folder.path, { folder: repository, out, base: null, jsonMetadata: metadataFile })).toBe(
      true,
    );
    const read = readMetadata(JSON.parse(await fs.readFile(metadataFile, "utf8")), "");
    if (!("value" in read) || read.value.result !== "built")
      throw new Error(`not a built metadata file: ${JSON.stringify(read)}`);
    expect(read.value.snapshot.videos[0]?.id).toBe("two-columns");
    expect(read.value.videos.map((video) => video.thumbnail)).toEqual(read.value.videos.map(() => null));
    expect(read.value.cues.length).toBeGreaterThan(0);
  },
);

test("aula build --thumbnails writes a PNG of each video and no metadata file", { timeout: 120_000 }, async () => {
  await using _run = await videoRun(await nodeEngine());
  await using folder = await temp();
  const repository = await twoColumns(folder.path, false);
  const out = path.join(folder.path, "out");
  const thumbs = path.join(folder.path, "thumbs");
  const caps = commandCapabilities(folder.path, narration(), [], []);
  expect(await runBuild(caps, folder.path, { folder: repository, out, base: null, thumbnails: thumbs })).toBe(true);
  const png = await fs.readFile(path.join(thumbs, "two-columns.png"));
  expect(isPng(png)).toBe(true);
  await expect(fs.access(path.join(folder.path, "aula-build.json"))).rejects.toThrow("ENOENT");
});

test(
  "site lists keys without speech and narrate checks the list before making local and host cues",
  { timeout: 120_000 },
  async () => {
    await using _run = await videoRun(await nodeEngine());
    await using folder = await temp();
    const repository = await twoColumns(folder.path, false);
    const out = path.join(folder.path, "dist");
    const metadataFile = path.join(folder.path, "aula-build.json");
    const thumbs = path.join(folder.path, "thumbs");
    const service = narration();
    const lines: string[] = [];
    const caps = commandCapabilities(folder.path, service, lines, []);
    expect(
      await runBuild(caps, folder.path, {
        folder: repository,
        out,
        base: null,
        jsonMetadata: metadataFile,
        thumbnails: thumbs,
      }),
    ).toBe(true);

    expect(service.calls).toEqual([]);
    const raw: unknown = JSON.parse(await fs.readFile(metadataFile, "utf8"));
    expect(CloudParsers.BuildBuilt.safeParse(raw).success).toBe(true);
    const read = readMetadata(raw, "");
    if (!("value" in read) || read.value.result !== "built")
      throw new Error(`not a built metadata file: ${JSON.stringify(read)}`);
    const metadata: BuildBuilt = read.value;
    const thumb = path.join(thumbs, "two-columns.png");
    expect(metadata).toMatchObject({
      contract: 1,
      aula: expect.any(String),
      result: "built",
      site: { root: "video", series: [{ title: expect.any(String), videos: ["two-columns"] }] },
      videos: [
        {
          id: "two-columns",
          title: "Two Columns",
          description: expect.anything(),
          chapters: 1,
          page: "two-columns/",
          thumbnail: thumb,
          narrator: "aula/george",
          preNarrators: ["aula/george"],
        },
      ],
      snapshot: {
        aula: metadata.aula,
        videos: [
          {
            id: "two-columns",
            title: "Two Columns",
            head: expect.stringMatching(/^[0-9a-f]{64}$/),
            chapters: [
              {
                id: expect.any(String),
                heading: expect.any(String),
                fingerprint: expect.stringMatching(/^[0-9a-f]{64}$/),
                picture: expect.stringMatching(/^[0-9a-f]{64}$/),
                items: expect.any(Array),
              },
            ],
          },
        ],
      },
      times: { check: expect.any(Number), site: expect.any(Number) },
    });
    expect(metadata.cdn.length).toBeGreaterThan(0);
    for (const file of metadata.cdn) {
      expect(file).toEqual({
        key: expect.stringMatching(/\S/),
        sha256: expect.stringMatching(/^[0-9a-f]{64}$/),
        bytes: expect.any(Number),
      });
      expect(file.bytes).toBeGreaterThan(0);
    }
    const description = metadata.videos[0]?.description;
    expect(description == null || typeof description === "string").toBe(true);
    expect(isPng(await fs.readFile(thumb))).toBe(true);
    // The npm id: the SHA-256 of the `sha256sum` lines of the files of `aula-npm/`, sorted by path.
    const npm = path.join(out, "aula-npm");
    const paths = (await fs.readdir(npm, { recursive: true, withFileTypes: true }))
      .filter((entry) => entry.isFile())
      .map((entry) => path.relative(npm, path.join(entry.parentPath, entry.name)).split(path.sep).join("/"))
      .toSorted((a, b) => (a < b ? -1 : 1));
    expect(metadata.npm.lite).toMatch(/^lite-[0-9a-f]{8}\.html$/);
    expect(paths).toContain(metadata.npm.lite);
    let sums = "";
    for (const file of paths) {
      const sha256 = createHash("sha256")
        .update(await fs.readFile(path.join(npm, file)))
        .digest("hex");
      sums += `${sha256}  ${file}\n`;
    }
    expect(metadata.npm.id).toBe(createHash("sha256").update(sums).digest("hex"));
    for (const page of ["index.html", "two-columns/index.html", "two-columns/article/index.html"]) {
      const html = await fs.readFile(path.join(out, page), "utf8");
      expect(html).toContain('"host":{"kind":"cloud","data":"aula-host.json"}}');
    }
    await expect(fs.access(path.join(out, "aula-cloud-voice.json"))).rejects.toThrow("ENOENT");
    await expect(fs.access(path.join(out, "aula-cue"))).rejects.toThrow("ENOENT");
    const first = metadata.cues[0];
    if (first == null) throw new Error("site has no cues");
    expect(first.video).toBe("two-columns");
    expect(first.key).not.toHaveProperty("voice");
    const list = path.join(folder.path, "missing.json");
    const dir = path.join(folder.path, "speech");
    const entries = await Promise.all(
      ["cloud-aura2/pandora", "aula/george"].map(async (voice) => ({
        hash: await cueHash(voice, first.key),
        voice,
        key: first.key,
      })),
    );
    await fs.writeFile(list, JSON.stringify([...entries, { ...entries[0], hash: "../wrong" }]));
    await expect(narrate(caps, list, dir, "http://narration")).rejects.toThrow("wrong cue hash");
    expect(service.calls).toEqual([]);
    await fs.writeFile(list, JSON.stringify(entries));
    await narrate(caps, list, dir, "http://narration");
    expect(service.calls.map((call) => call.path)).toEqual(["/speech"]);
    // The host accepts these texts and no other.
    expect(service.calls.map((call) => call.body)).toEqual(sentenceTexts(first.key));
    for (const entry of entries) {
      const cue = getEngine(tested).tts.readFinishedCue(await fs.readFile(path.join(dir, entry.hash)));
      expect(cue.samples.length).toBeGreaterThan(0);
    }
  },
);

test(
  "aula build --json-metadata with a check error: a failed metadata file, exit is true, and no site is written",
  { timeout: 120_000 },
  async () => {
    await using _run = await videoRun(await nodeEngine());
    await using folder = await temp();
    const repository = await twoColumns(folder.path, true);
    const out = path.join(folder.path, "dist");
    const metadataFile = path.join(folder.path, "aula-build.json");
    const service = narration();
    const caps = commandCapabilities(folder.path, service, [], []);
    expect(
      await runBuild(caps, folder.path, {
        folder: repository,
        out,
        base: null,
        jsonMetadata: metadataFile,
      }),
    ).toBe(true);
    const metadata: unknown = JSON.parse(await fs.readFile(metadataFile, "utf8"));
    expect(readMetadata(metadata, "")).toEqual({ value: metadata });
    expect(metadata).toEqual({
      contract: 1,
      aula: expect.any(String),
      result: "failed",
      errors: [{ video: "two-columns", chapter: 1, message: expect.stringContaining("say"), fix: expect.any(String) }],
      times: { check: expect.any(Number) },
    });
    expect(service.calls).toEqual([]);
    await expect(fs.access(out)).rejects.toThrow("ENOENT");
  },
);

test(
  "aula build --json-metadata with a check error: the CLI writes a failed file and exits with 0",
  { timeout: 120_000 },
  async () => {
    await using folder = await temp();
    const repository = await twoColumns(folder.path, true);
    const out = path.join(folder.path, "dist");
    const metadataFile = path.join(folder.path, "aula-build.json");
    const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
    const ran = spawnSync("node", [cli, "build", out, "--json-metadata", metadataFile], {
      cwd: repository,
      encoding: "utf8",
    });
    expect(ran.status).toBe(0);
    const metadata: unknown = JSON.parse(await fs.readFile(metadataFile, "utf8"));
    expect(CloudParsers.BuildFailed.safeParse(metadata).success).toBe(true);
    expect(readMetadata(metadata, "")).toEqual({ value: metadata });
    expect(metadata).toEqual({
      contract: 1,
      aula: expect.any(String),
      result: "failed",
      errors: [
        {
          video: "two-columns",
          chapter: 1,
          message: expect.stringContaining("say"),
          fix: expect.any(String),
        },
      ],
      times: { check: expect.any(Number) },
    });
    expect(existsSync(out)).toBe(false);
  },
);

test(
  "aula build --json-metadata with a thumbnail that cannot be drawn: result failed",
  { timeout: 120_000 },
  async () => {
    await using _run = await videoRun(await nodeEngine());
    await using folder = await temp();
    const repository = await twoColumns(folder.path, false);
    await fs.writeFile(
      path.join(repository, "thumbnail.ts"),
      'import { AulaThumbnail } from "@beff/aula";\nexport default AulaThumbnail(() => {\n  throw new Error("the thumbnail cannot be drawn");\n});\n',
    );
    const out = path.join(folder.path, "dist");
    const metadataFile = path.join(folder.path, "aula-build.json");
    const thumbs = path.join(folder.path, "thumbs");
    const caps = commandCapabilities(folder.path, narration(), [], []);
    expect(
      await runBuild(caps, folder.path, {
        folder: repository,
        out,
        base: null,
        jsonMetadata: metadataFile,
        thumbnails: thumbs,
      }),
    ).toBe(true);
    const metadata: unknown = JSON.parse(await fs.readFile(metadataFile, "utf8"));
    expect(CloudParsers.BuildFailed.safeParse(metadata).success).toBe(true);
    expect(readMetadata(metadata, "")).toEqual({ value: metadata });
    expect(metadata).toEqual({
      contract: 1,
      aula: expect.any(String),
      result: "failed",
      errors: [
        {
          video: "two-columns",
          chapter: null,
          message: expect.stringContaining("thumbnail"),
          fix: null,
        },
      ],
      times: { check: expect.any(Number) },
    });
    await expect(fs.access(out)).rejects.toThrow("ENOENT");
  },
);

test("narrate owns the speech URL", () => {
  expect(parseArgs("narrate", ["missing.json", "out", "--narrator-url", "http://n"]).values.get("--narrator-url")).toBe(
    "http://n",
  );
  expect(() => parseArgs("build", ["out", "--narration"])).toThrow("--narration");
  expect(() => parseArgs("build", ["out", "--narrator-url", "http://n"])).toThrow("--narrator-url");
});

test("each file of a site is in aula-npm/, in aula-cdn/ with --copy-cdn, or is user content", async () => {
  await using _run = await videoRun(await nodeEngine());
  await using repositoryFolder = await temp();
  const repository = repositoryFolder.path;
  await using outFolder = await temp();
  const out = outFolder.path;
  await write(repository, {
    ...ROOT_FILES,
    "index.ts": seriesModule("s", "T", ["a"], ""),
    "a/index.ts": emptyProject("a", "A", false),
  });
  await buildSite(capabilities([]), { folder: repository, out, base: null });
  const user = /^(index\.html|isolation-[0-9a-f]{8}\.js|llms\.txt|site-[0-9a-f]+\.json)$/;
  for (const file of (await filesIn(out)).files) {
    if (file.startsWith("aula-npm/")) continue;
    if (file.startsWith("aula-cdn/")) throw new Error(`${file} is a CDN copy with no --copy-cdn`);
    if (user.test(file) || file.startsWith("a/") || file.startsWith("s/")) continue;
    throw new Error(`${file} is not aula-npm/, aula-cdn/ or user content`);
  }
  expect((await filesIn(out)).files.some((file) => file.startsWith("aula-npm/"))).toBe(true);

  await buildSite(capabilities([]), { folder: repository, out, base: null, copyCdn: true });
  const copied = (await filesIn(out)).files.filter((file) => file.startsWith("aula-cdn/"));
  expect(copied.length).toBeGreaterThan(0);
  for (const file of (await filesIn(out)).files) {
    if (file.startsWith("aula-npm/") || file.startsWith("aula-cdn/")) continue;
    if (user.test(file) || file.startsWith("a/") || file.startsWith("s/")) continue;
    throw new Error(`${file} is not aula-npm/, aula-cdn/ or user content`);
  }
  const list = await listJson(out);
  for (const hosted of list.paths.hosted) {
    expect(hosted.url.startsWith("aula-cdn/")).toBe(true);
    expect(copied).toContain(hosted.url);
    expect(hosted.url).toBe(`aula-cdn/${hosted.key}`);
  }
});

test("the aula-npm/ of two repositories has the same bytes", async () => {
  await using _run = await videoRun(await nodeEngine());
  await using firstFolder = await temp();
  await using secondFolder = await temp();
  await using firstOut = await temp();
  await using secondOut = await temp();
  await write(firstFolder.path, {
    ...ROOT_FILES,
    "index.ts": seriesModule("s", "One", ["a"], ""),
    "a/index.ts": emptyProject("a", "A", false),
  });
  await write(secondFolder.path, {
    ...ROOT_FILES,
    "index.ts": seriesModule("s", "Two", ["b"], ""),
    "b/index.ts": emptyProject("b", "B", false),
  });
  await buildSite(capabilities([]), { folder: firstFolder.path, out: firstOut.path, base: null });
  await buildSite(capabilities([]), { folder: secondFolder.path, out: secondOut.path, base: null });
  const first = (await filesIn(firstOut.path)).files.filter((file) => file.startsWith("aula-npm/"));
  const second = (await filesIn(secondOut.path)).files.filter((file) => file.startsWith("aula-npm/"));
  expect(first).toEqual(second);
  expect(first.length).toBeGreaterThan(0);
  for (const file of first) {
    const a = await fs.readFile(path.join(firstOut.path, file));
    const b = await fs.readFile(path.join(secondOut.path, file));
    expect(a.equals(b)).toBe(true);
  }
});

test("aula.json with cloud requires a cloud initial narrator after theme inheritance, and no local pre-narrator", async () => {
  await using _run = await videoRun(await nodeEngine());
  await using repository = await temp();
  await using out = await temp();
  await write(repository.path, {
    "aula.json": JSON.stringify({
      entry: "./index.ts",
      theme: "./theme.ts",
      language: "en",
      cloud: "https://videos.example.com",
    }),
    "theme.ts": "export default {};",
    "index.ts": seriesModule("s", "T", ["intro"], ""),
    "intro/index.ts": emptyProject("intro", "A", false),
  });
  await expect(buildSite(capabilities([]), { folder: repository.path, out: out.path, base: null })).rejects.toThrow(
    "cloud initial narrator",
  );
  await write(repository.path, {
    "theme.ts":
      'export default {narration:{narrator:"cloud-aura2/pandora",preNarrators:["cloud-aura2/pandora","aula/george"]}};',
  });
  await expect(buildSite(capabilities([]), { folder: repository.path, out: out.path, base: null })).rejects.toThrow(
    "the video intro pre-narrates the local voice aula/george: a local voice narrates live in the full player.",
  );
  await write(repository.path, { "theme.ts": 'export default {narration:{narrator:"cloud-aura2/pandora"}};' });
  await buildSite(capabilities([]), { folder: repository.path, out: out.path, base: null });
  expect(existsSync(path.join(out.path, "index.html"))).toBe(true);
});
