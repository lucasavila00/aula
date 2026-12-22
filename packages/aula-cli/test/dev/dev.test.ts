import {
  getEngine,
  catalogLanguage,
  catalogVoice,
  PAGE_DATA_ID,
  type TexCapability,
  type PinnedFile,
  type RunStorageCapability,
  type AssetsCapability,
  type SiteList,
  type SiteListJson,
} from "aula-engine";
import type { ClockCapability, HttpCapability, LogCapability } from "aula-engine/capability";
import { createHash } from "node:crypto";
import { readdirSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { type PageData, PROVIDED_IMPORTS, VIEWS } from "aula-project";
import { assetCache, hostedFiles } from "aula-voice/node";
import type {
  HostedFilesCapability,
  ListenCapability,
  RepositoryModulesCapability,
  WatchCapability,
} from "../../src/capabilities.ts";
import type { FsCapability } from "aula-voice/node";
import { stillClock } from "../fixtures/clock.ts";
import { lineLog, testFs } from "../fixtures/capabilities.ts";
import { THUMBNAIL_MODULE } from "../fixtures/thumbnail-module.ts";
import { buildSite } from "../../src/build.ts";
import { nodeListen } from "../fixtures/node-listen.ts";
import { serve } from "../../src/dev/server.ts";
import { videoRun } from "@beff/aula";
import { pageEngine } from "aula-engine/test";
import { nodeModules } from "../fixtures/node-modules.ts";

/** The root bag of a test. */
const tested = await pageEngine();

/** The engine of the tests, its catalog and the English aula voice's weight file. */
const catalogNow = () => getEngine(tested).site.catalog();
const defaultVoiceFile = (language: "en" | "pt-br" | "es") => {
  const catalog = catalogNow();
  const file = catalogVoice(catalog, catalogLanguage(catalog, language).defaultVoice).files[0];
  if (file == null) throw new Error(`the default voice of ${language} has no file`);
  return file;
};
const aulaVoiceWeights = () => defaultVoiceFile("en");

/** The URL path of the copy of `file` on `aula dev` (`site-paths` of the engine). */
function servedAt(file: PinnedFile): string {
  const options = { series: [], hosted: [file], localAssets: true };
  return `/${getEngine(tested).site.sitePaths([], options).hosted[0]?.url ?? ""}`;
}

/** The site of a site list that has no diagnostics. */
function rightOf(json: SiteListJson): SiteList {
  if (json._tag === "Left") throw new Error("the site list has diagnostics");
  return json.right;
}

/** Waits for a line from `start` that prints the loopback URL of the server, and gives it. */
async function loopbackUrl(lines: string[], start: number): Promise<string> {
  for (;;) {
    const url = lines
      .slice(start)
      .map((line) => /http:\/\/127\.0\.0\.1:\d+/.exec(line)?.[0])
      .find((found) => found != null);
    if (url != null) return url;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

/** The manifest of a video bundle (`aula-bundle-<hash>.json`): its entry file, the file of each path
 * that a scene imports, and its files. */
interface Manifest {
  entry: string;
  media: Record<string, string>;
  files: { path: string }[];
}

/** The name of the site list served at `url`, from the data of the root page. */
async function listNameAt(url: string): Promise<string> {
  const html = await (await fetch(`${url}/`)).text();
  const name = /"list":"(site-[0-9a-f]{8}\.json)"/.exec(html)?.[1];
  if (name == null) throw new Error("the root page names no site list");
  return name;
}

/** The site list served at `url`. */
async function listAt(url: string): Promise<SiteList> {
  return rightOf(JSON.parse(await (await fetch(`${url}/${await listNameAt(url)}`)).text()));
}

/** The URL of the manifest of the bundle of the video `id` served at `url`. */
async function manifestAt(url: string, id: string): Promise<string> {
  const video = (await listAt(url)).paths.videos.find((one) => one.id === id);
  return `${url}/${id}/${video?.manifest ?? ""}`;
}

/** The name of the site list written in `folder`: its one `site-<hash>.json`. */
async function listFileIn(folder: string): Promise<string> {
  const names = (await fs.readdir(folder)).filter((name) => /^site-[0-9a-f]+\.json$/.test(name));
  const [name] = names;
  if (name == null || names.length !== 1) throw new Error(`no single site list in ${folder}`);
  return name;
}

/** Writes the `aula.json` of the repository `repository`, whose entry module is `entry`, and its theme module. */
async function writeRepository(repository: string, entry: string): Promise<void> {
  await fs.writeFile(
    path.join(repository, "aula.json"),
    JSON.stringify({ entry, theme: "./theme.ts", language: "en" }),
  );
  await fs.writeFile(path.join(repository, "theme.ts"), "export default {};\n");
}

describe("aula dev", () => {
  test("a URL path is the candidates of a file of the site: a folder is its index.html", async () => {
    await using _run = await videoRun(await pageEngine());
    const { site: engineSite } = getEngine(tested);
    expect(engineSite.urlFiles("/")).toEqual(["index.html"]);
    expect(engineSite.urlFiles("/demo/")).toEqual(["demo/index.html"]);
    expect(engineSite.urlFiles("/demo/media/a%20b/c.png")).toEqual([
      "demo/media/a b/c.png",
      "demo/media/a b/c.png/index.html",
    ]);
    expect(engineSite.urlFiles("/demo/media/%E0%A4%A")).toBeUndefined();
  });

  test("openHost maps all-interfaces binds to a loopback URL host", async () => {
    await using _run = await videoRun(await pageEngine());
    const { site: engineSite } = getEngine(tested);
    expect(engineSite.openHost("127.0.0.1")).toBe("127.0.0.1");
    expect(engineSite.openHost("0.0.0.0")).toBe("127.0.0.1");
    expect(engineSite.openHost("::")).toBe("[::1]");
    expect(engineSite.openHost("[::]")).toBe("[::1]");
    expect(engineSite.openHost("::1")).toBe("[::1]");
    expect(engineSite.openHost("192.168.1.5")).toBe("192.168.1.5");
  });

  test("serves the files of the site: the pages, the site list and the bundle of each video, and 404 for each other path", async () => {
    await using _run = await videoRun(await pageEngine());
    await using repositoryFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-dev-"));
    const repository = repositoryFolder.path;
    await fs.mkdir(path.join(repository, "01-demo", "pictures"), { recursive: true });
    await fs.writeFile(
      path.join(repository, "01-demo", "index.ts"),
      'import { AulaVideo, m, say } from "@beff/aula";\nimport a from "./pictures/a.png";\nexport const picture = a;\nexport default AulaVideo({ thumbnail: () => import("./thumbnail.ts"), id: "demo", music: false, title: say`Demo`, chapters: [] });\n',
    );
    await fs.writeFile(path.join(repository, "01-demo", "thumbnail.ts"), THUMBNAIL_MODULE);
    // The imported picture is a media file of the bundle of the video.
    await fs.writeFile(path.join(repository, "01-demo", "pictures", "a.png"), "png-bytes");
    await writeRepository(repository, "./index.ts");
    await fs.writeFile(
      path.join(repository, "index.ts"),
      'import { AulaSeries } from "@beff/aula";\nimport demo from "./01-demo/index.ts";\nexport default AulaSeries({ id: "site", title: "Site", videos: [demo] });\n',
    );

    const lines: string[] = [];
    const watched: string[] = [];
    /** The paths of the hosted files that the server asked for. */
    const hosted: string[] = [];
    const stop = Promise.withResolvers<void>();
    const capabilities = Capabilities.create<
      | AssetsCapability
      | ClockCapability
      | FsCapability
      | RepositoryModulesCapability
      | HostedFilesCapability
      | ListenCapability
      | RunStorageCapability
      | LogCapability
      | TexCapability
      | WatchCapability
    >({
      ...tested,
      clock: stillClock,
      fs: testFs,
      repositoryModules: nodeModules,
      log: lineLog(lines, null),
      listen: nodeListen,
      watch: (folder) => {
        watched.push(folder);
        return { close: () => undefined };
      },
      hostedFiles: (files) => {
        hosted.push(...files.map((file) => file.path));
        return Promise.resolve(files.map((file) => new TextEncoder().encode(`voice ${file.path}`)));
      },
    });

    const running = serve(capabilities, { repository, port: 0, stopped: stop.promise });
    const url = await loopbackUrl(lines, 0);
    try {
      const listRes = await fetch(`${url}/${await listNameAt(url)}`);
      expect(listRes.status).toBe(200);
      expect(listRes.headers.get("content-type")).toBe("application/json");
      const bundled: SiteListJson = JSON.parse(await listRes.text());
      expect(bundled).toMatchObject({
        _tag: "Right",
        right: {
          root: "series",
          title: "Site",
          series: [
            { id: "site", title: "Site", videos: [{ id: "demo", title: "Demo", description: null, chapters: 0 }] },
          ],
        },
      });
      expect(rightOf(bundled).paths.videos.map((video) => video.bundle)).toEqual(["demo/"]);
      expect(watched).toContain(path.join(repository, "01-demo"));
      // The manifest of the bundle of the video: its entry file and its media file.
      const manifestRes = await fetch(await manifestAt(url, "demo"));
      expect(manifestRes.headers.get("content-type")).toBe("application/json");
      const manifest: Manifest = JSON.parse(await manifestRes.text());
      const { entry } = manifest;
      const listed = manifest.files.map((file) => file.path);
      const picture = manifest.media["01-demo/pictures/a.png"] ?? "";
      expect(picture).toMatch(/^media\/01-demo\/pictures\/a-[0-9a-f]{8}\.png$/);
      expect(listed).toContain(picture);
      // The entry file of the code, which imports the packages of this build.
      const code = await fetch(`${url}/demo/${entry}`);
      expect(code.headers.get("content-type")).toBe("text/javascript");
      const text = await code.text();
      expect(text).toMatch(/from "\.\/aula-provide-beff-aula-[0-9a-f]{8}\.js"/);
      expect(text).not.toContain("assets/");
      expect(text).not.toContain(PROVIDED_IMPORTS["@beff/aula"]);

      // The pages: the list and the video, each with its title.
      const index = await fetch(`${url}/`);
      expect(index.headers.get("content-type")).toBe("text/html; charset=utf-8");
      expect(await index.text()).toContain("<title>Site</title>");
      expect(await (await fetch(`${url}/demo/`)).text()).toContain("<title>Demo</title>");
      // A repository that exports a series has no page of a series.
      expect((await fetch(`${url}/site/`)).status).toBe(404);

      // The media files of the bundle, and no other file of the folder.
      const mediaRes = await fetch(`${url}/demo/${picture}`);
      expect(mediaRes.status).toBe(200);
      expect(mediaRes.headers.get("content-type")).toBe("image/png");
      expect(await mediaRes.text()).toBe("png-bytes");
      for (const other of [
        "/media/01-demo/pictures/a.png",
        "/demo/media/01-demo/pictures/a.png",
        "/demo/media/01-demo/index.ts",
        "/demo/media/.git/config",
        "/demo/media/..%2Fsecret",
        "/nothing/",
        "/x.png",
      ]) {
        expect((await fetch(`${url}${other}`)).status).toBe(404);
      }

      // Each hosted file of the site (`paths` of its list), from the asset cache, at
      // `/aula-cdn/<key>`; no other path there.
      const { hosted: files } = rightOf(bundled).paths;
      const weights = files.find((file) => file.sha256 === aulaVoiceWeights().sha256);
      expect(weights?.url).toBe(servedAt(aulaVoiceWeights()).slice(1));
      const weightsRes = await fetch(`${url}${servedAt(aulaVoiceWeights())}`);
      expect(weightsRes.status).toBe(200);
      expect(await weightsRes.text()).toBe(`voice ${weights?.path ?? ""}`);
      expect((await fetch(`${url}/aula-cdn/${aulaVoiceWeights().name}`)).status).toBe(404);
      // An en repository: the weight files of the other languages are not in the site.
      for (const language of ["pt-br", "es"] as const) {
        expect((await fetch(`${url}${servedAt(defaultVoiceFile(language))}`)).status).toBe(404);
      }
      // A file of another voice (#934): each voice of the table.
      const [maeve] = catalogVoice(catalogNow(), "phonon/maeve").files;
      if (!maeve) throw new Error("no file");
      expect((await fetch(`${url}${servedAt(maeve)}`)).status).toBe(200);

      // An en repository: no file of a tagger, and the server asks the asset cache for none.
      const taggerFiles = catalogNow().taggers.flatMap((row) => row.files);
      for (const file of taggerFiles) expect((await fetch(`${url}${servedAt(file)}`)).status).toBe(404);
      expect(hosted.filter((file) => taggerFiles.some((tagger) => file.endsWith(`/${tagger.name}`)))).toEqual([]);

      // Timing warnings are not a web route: use `aula check` / `aula preview`.
      expect((await fetch(`${url}/warnings`, { method: "POST", body: "[]" })).status).toBe(404);
    } finally {
      stop.resolve();
      await running;
    }
  });

  test("listens on --host and prints a loopback URL when binding 0.0.0.0", async () => {
    await using _run = await videoRun(await pageEngine());
    await using repositoryFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-dev-host-"));
    const repository = repositoryFolder.path;
    await fs.mkdir(path.join(repository, "01-demo"), { recursive: true });
    await fs.writeFile(
      path.join(repository, "01-demo", "index.ts"),
      'import { AulaVideo, m, say } from "@beff/aula";\nexport default AulaVideo({ thumbnail: () => import("./thumbnail.ts"), id: "demo", music: false, title: say`Demo`, chapters: [] });\n',
    );
    await fs.writeFile(path.join(repository, "01-demo", "thumbnail.ts"), THUMBNAIL_MODULE);
    await writeRepository(repository, "./01-demo/index.ts");

    const lines: string[] = [];
    const stop = Promise.withResolvers<void>();
    const capabilities = Capabilities.create<
      | AssetsCapability
      | ClockCapability
      | FsCapability
      | RepositoryModulesCapability
      | HostedFilesCapability
      | ListenCapability
      | RunStorageCapability
      | LogCapability
      | TexCapability
      | WatchCapability
    >({
      ...tested,
      clock: stillClock,
      fs: testFs,
      repositoryModules: nodeModules,
      log: lineLog(lines, null),
      listen: nodeListen,
      watch: () => ({ close: () => undefined }),
      hostedFiles: (files) => Promise.resolve(files.map((file) => new TextEncoder().encode(`voice ${file.path}`))),
    });

    const running = serve(capabilities, { repository, port: 0, host: "0.0.0.0", stopped: stop.promise });
    const url = await loopbackUrl(lines, 0);
    expect(lines.find((line) => line.includes("in a browser")) ?? "").toMatch(
      /open http:\/\/127\.0\.0\.1:\d+\/ in a browser \(listening on 0\.0\.0\.0\)/,
    );
    try {
      expect((await fetch(`${url}/${await listNameAt(url)}`)).status).toBe(200);
    } finally {
      stop.resolve();
      await running;
    }
  });

  test("prints each change that it sees: the files of a video, a video added, a new order, a video removed", async () => {
    await using _run = await videoRun(await pageEngine());
    await using repositoryFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-dev-changes-"));
    const repository = repositoryFolder.path;
    /** Writes the video `id` in the folder `folder`; its `index.ts` imports `intro.ts`. */
    const video = async (folder: string, id: string): Promise<void> => {
      await fs.mkdir(path.join(repository, folder), { recursive: true });
      await fs.writeFile(path.join(repository, folder, "intro.ts"), `export const intro = "${id}";\n`);
      await fs.writeFile(
        path.join(repository, folder, "index.ts"),
        `import { AulaVideo, m, say } from "@beff/aula";\nimport { intro } from "./intro.ts";\nexport const words = intro;\nexport default AulaVideo({ thumbnail: () => import("./thumbnail.ts"), id: "${id}", music: false, title: say\`Video ${id}\`, chapters: [] });\n`,
      );
      await fs.writeFile(path.join(repository, folder, "thumbnail.ts"), THUMBNAIL_MODULE);
    };
    /** Writes the series of the repository with the videos of `folders`, in that order. */
    const series = (folders: readonly string[]): Promise<void> =>
      fs.writeFile(
        path.join(repository, "index.ts"),
        'import { AulaSeries } from "@beff/aula";\n' +
          folders.map((folder, i) => `import v${String(i)} from "./${folder}/index.ts";\n`).join("") +
          `export default AulaSeries({ id: "site", title: "Site", videos: [${folders.map((_, i) => `v${String(i)}`).join(", ")}] });\n`,
      );
    await video("01-one", "one");
    await video("02-two", "two");
    await series(["01-one", "02-two"]);
    await writeRepository(repository, "./index.ts");

    const lines: string[] = [];
    let timers: (() => void)[] = [];
    let changed: ((file: string) => void) | undefined | null;
    const stop = Promise.withResolvers<void>();
    const capabilities = Capabilities.create<
      | AssetsCapability
      | ClockCapability
      | FsCapability
      | RepositoryModulesCapability
      | HostedFilesCapability
      | ListenCapability
      | RunStorageCapability
      | LogCapability
      | TexCapability
      | WatchCapability
    >({
      ...tested,
      clock: {
        ...stillClock,
        after: (_seconds, then) => {
          timers.push(then);
          return { [Symbol.dispose]: () => void (timers = timers.filter((one) => one !== then)) };
        },
      },
      fs: testFs,
      repositoryModules: nodeModules,
      log: lineLog(lines, lines),
      listen: nodeListen,
      watch: (_folder, listener) => {
        changed = listener;
        return { close: () => undefined };
      },
      hostedFiles: () => Promise.resolve([]),
    });

    const running = serve(capabilities, { repository, port: 0, stopped: stop.promise });
    const url = await loopbackUrl(lines, 0);
    /** The name of the site list before each change. */
    const names: string[] = [];
    /** The files `files` change, the quiet time passes, and the server makes its files again: the
     * lines that it printed. */
    const change = async (...files: string[]): Promise<string[]> => {
      names.push(await listNameAt(url));
      const start = lines.length;
      for (const file of files) changed?.(path.join(repository, file));
      const due = timers;
      timers = [];
      for (const then of due) then();
      // The root page names the new list.
      expect((await listAt(url)).root).toBe("series");
      return lines.slice(start);
    };
    try {
      await fs.writeFile(path.join(repository, "01-one", "intro.ts"), 'export const intro = "one, again";\n');
      expect(await change("01-one/intro.ts", "01-one/intro.ts")).toEqual(["aula dev: one changed: intro.ts"]);

      await video("03-three", "three");
      await series(["01-one", "02-two", "03-three"]);
      expect(await change("03-three", "index.ts")).toEqual([
        "aula dev: video added: three",
        "aula dev: changed, no video uses it: index.ts",
      ]);

      await series(["02-two", "01-one", "03-three"]);
      expect(await change("index.ts")).toEqual([
        "aula dev: the list of videos changed: order",
        "aula dev: changed, no video uses it: index.ts",
      ]);

      await series(["02-two", "01-one"]);
      await fs.rm(path.join(repository, "03-three"), { recursive: true });
      expect(await change("index.ts", "03-three")).toEqual([
        "aula dev: video removed: three",
        "aula dev: changed, no video uses it: index.ts",
      ]);
      // The bundler drops the text that no code uses, so the first change gives the same site. Each
      // other change gives the list a new name, and the server has no list of before.
      names.push(await listNameAt(url));
      expect(names[1]).toBe(names[0]);
      expect(new Set(names).size).toBe(4);
      expect((await fetch(`${url}/${names[0] ?? ""}`)).status).toBe(404);
    } finally {
      stop.resolve();
      await running;
    }
  }, 30_000);
});

/** The example projects: `aula dev` in fixtures. */
const FIXTURES = fileURLToPath(new URL("../../../../fixtures", import.meta.url));
/** The built page of the CLI's npm package (aula-player builds it). */
const PAGE_ASSETS = fileURLToPath(new URL("../../web/site/aula-npm/assets/", import.meta.url));
/** The asset cache: the server gets the weight file there, as the CLI does. */
const CACHE = assetCache(process.env, os.homedir());
/** The JSON of the data of a page. */
const DATA = new RegExp(`(?<=<script id="${PAGE_DATA_ID}"[^>]*>)[^<]*(?=</script>)`);
/** The script that compares the version of a page with the server: only a static page has it. */
const VERSION_SCRIPT = /<script data-aula-host="static">[^]*?<\/script>/;

/** The data of the page `html`. */
const dataOf = (html: string): PageData => JSON.parse(DATA.exec(html)?.[0] ?? "null");

/** The host in the data of the page `html`. */
const hostOf = (html: string): PageData["host"] => dataOf(html).host;

/** The page `html` without what differs between a static page and a page of `aula dev`: the host and
 * the version script, and where the page loads the site list and the weight file. */
const withoutHost = (html: string): string => {
  const { host: _host, list: _list, weights, ...data } = dataOf(html);
  return html
    .replace(VERSION_SCRIPT, "")
    .replace(DATA, () => JSON.stringify({ ...data, weights: { ...weights, url: "" } }));
};

/** The path of `file` (a path of a site) as a URL path. */
const urlOf = (file: string): string => `/${file.split("/").map(encodeURIComponent).join("/")}`;

// `aula dev` in fixtures, as a browser or `curl` gets it (ADR 04): the routes, the headers, and the
// files, which are the files of `aula build` in fixtures. The files of the asset cache are real.
describe("aula dev in fixtures", () => {
  const lines: string[] = [];
  const stop = Promise.withResolvers<void>();
  let running: Promise<void> | undefined | null;
  let url = "";
  let written: fs.DisposableTempDir | undefined | null;
  let suiteRun: AsyncDisposable | null | undefined;
  /** The folder of `aula build` in fixtures. */
  /** The HTTP status of each route, one request at a time (a POST sends a text to speak). */
  const statuses = async (
    routes: readonly string[],
    method: "GET" | "HEAD" | "POST",
  ): Promise<Record<string, number>> => {
    const result: Record<string, number> = {};
    for (const route of routes) {
      const init: RequestInit = method === "POST" ? { method, body: '{"text":"A bank."}' } : { method };
      result[route] = (await fetch(`${url}${route}`, init)).status;
    }
    return result;
  };
  const out = (): string => {
    if (written == null) throw new Error("the site of fixtures is not written");
    return written.path;
  };

  // It builds the site of fixtures two times (esbuild and the engine), for `aula build` and for the
  // server: more than the default 10 seconds of a hook on a CI runner.
  beforeAll(async () => {
    suiteRun = await videoRun(await pageEngine());
    const base = Capabilities.create<
      | AssetsCapability
      | FsCapability
      | RepositoryModulesCapability
      | HttpCapability
      | RunStorageCapability
      | LogCapability
      | TexCapability
    >({
      ...tested,
      fs: testFs,
      repositoryModules: nodeModules,
      http: (at, init) => fetch(at, init?.headers == null ? {} : { headers: init.headers }),
      log: lineLog(lines, lines),
    });
    const capabilities = Capabilities.extend(
      base,
      Capabilities.create<ClockCapability | HostedFilesCapability | ListenCapability | WatchCapability>({
        clock: stillClock,
        listen: nodeListen,
        watch: () => ({ close: () => undefined }),
        hostedFiles: (files) => hostedFiles(base, CACHE, files),
      }),
    );
    written = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-dev-fixtures-"));
    if (!(await buildSite(capabilities, { folder: FIXTURES, out: written.path, base: null }))) {
      throw new Error(`aula build in fixtures failed: ${lines.join("\n")}`);
    }
    running = serve(capabilities, { repository: FIXTURES, port: 0, stopped: stop.promise });
    const start = lines.length;
    url = await loopbackUrl(lines, start);
    // The server makes its files once, at its start: the tests wait for them here.
    const bundle = await fetch(`${url}/${await listNameAt(url)}`, { method: "HEAD" });
    if (!bundle.ok) throw new Error(`aula dev: the site list is HTTP ${String(bundle.status)}: ${lines.join("\n")}`);
  }, 60_000);

  afterAll(async () => {
    stop.resolve();
    await running;
    await written?.[Symbol.asyncDispose]();
    await suiteRun?.[Symbol.asyncDispose]();
  });

  test("each file of the site of fixtures has the same bytes on aula dev, apart from the hosts of the pages, and only the pages and llms.txt are asked for again", async () => {
    await using _run = await videoRun(await pageEngine());
    const paths = (await fs.readdir(out(), { recursive: true }))
      .filter((file) => statSync(path.join(out(), file)).isFile())
      .map((file) => file.split(path.sep).join("/"));
    expect(paths).toContain("index.html");
    const list = await listFileIn(out());
    // The bundle of each video, in its folder.
    expect(paths.filter((file) => /^two-columns\/aula-bundle-[0-9a-f]{8}\.json$/.test(file))).toHaveLength(1);
    /** How the served file compares with the written file. */
    const compare = async (file: string): Promise<string> => {
      // The site list has another name on aula dev: it says where the page loads the hosted files.
      const response = await fetch(`${url}${urlOf(file === list ? await listNameAt(url) : file)}`);
      if (response.status !== 200) return `HTTP ${String(response.status)}`;
      // The two cache rules (ADR 44): the pages and `llms.txt` have a fixed name.
      const cache = response.headers.get("cache-control");
      if (cache !== (/^llms\.txt$|(^|\/)index\.html$/.test(file) ? "no-cache" : "public, max-age=31536000, immutable"))
        return `Cache-Control: ${cache ?? "none"}`;
      const served = Buffer.from(await response.arrayBuffer());
      const own = await fs.readFile(path.join(out(), ...file.split("/")));
      // The site list: the same, apart from where the page loads the hosted files.
      if (file === list) {
        const sameSite = (bytes: Buffer): unknown => {
          const right = rightOf(JSON.parse(bytes.toString("utf8")));
          return {
            ...right,
            paths: { ...right.paths, hosted: right.paths.hosted.map((one) => one.path) },
            // aula dev has the copies of the hosted files; this site does not.
            files: right.files.filter((one) => !one.startsWith("aula-cdn/")),
          };
        };
        return JSON.stringify(sameSite(served)) === JSON.stringify(sameSite(own)) ? "same" : "other bytes";
      }
      // A page of a video or a list. The files of the player (the player lite too) have no data.
      const [page, dev] = [own.toString("utf8"), served.toString("utf8")];
      if (file.startsWith("aula-npm/") || !file.endsWith("index.html"))
        return served.equals(own) ? "same" : "other bytes";
      if (hostOf(page).kind !== "static" || !VERSION_SCRIPT.test(page)) return "not a static page";
      if (hostOf(dev).kind !== "dev" || VERSION_SCRIPT.test(dev)) return "not a page of aula dev";
      return withoutHost(page) === withoutHost(dev) ? "same" : "other bytes";
    };
    const results: Record<string, string> = {};
    for (const file of paths) results[file] = await compare(file);
    expect(results).toEqual(Object.fromEntries(paths.map((file) => [file, "same"])));
  });

  // `llms.txt`: the same bytes as `aula build` writes (the test above compares each file), served
  // as plain text. A video has no Markdown file (#1941): the article view makes its Markdown.
  test("llms.txt is served as plain text and links the article page; no Markdown file is served", async () => {
    await using _run = await videoRun(await pageEngine());
    const list = await fetch(`${url}/llms.txt`);
    expect(list.status).toBe(200);
    expect(list.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(await list.text()).toContain("- [Start Here](start-here/article/)\n");
    expect((await fetch(`${url}/start-here/index.md`)).status).toBe(404);
  });

  test("the site list is JSON with the site; each file of the manifest of a bundle is served, and no other file of the folder", async () => {
    await using _run = await videoRun(await pageEngine());
    const response = await fetch(`${url}/${await listNameAt(url)}`);
    expect(response.headers.get("content-type")).toBe("application/json");
    const json: SiteListJson = JSON.parse(await response.text());
    if (json._tag === "Left") throw new Error("the site list of fixtures has diagnostics");
    expect(json.right.title).toBe("Aula fixtures");
    const manifest: Manifest = JSON.parse(await (await fetch(await manifestAt(url, "embed-clip"))).text());
    const files = manifest.files.map((file) => file.path);
    expect(files).toContain(manifest.media["embed-clip/clips/demo.mp4"]);
    const listed = files.map((file) => urlOf(`embed-clip/${file}`));
    expect(await statuses(listed, "HEAD")).toEqual(Object.fromEntries(listed.map((route) => [route, 200])));
    const others = [
      "/embed-clip/media/embed-clip/index.ts",
      "/embed-clip/media/embed-clip/clips/demo.mp4",
      "/embed-clip/media/.git/config",
      "/embed-clip/media/..%2Fexamples%2Fpackage.json",
      "/media/embed-clip/clips/demo.mp4",
    ];
    expect(await statuses(others, "GET")).toEqual(Object.fromEntries(others.map((route) => [route, 404])));
  });

  test("the app pages of the site are the pages of its paths (`paths` of its list), on aula build and on aula dev; each other path of a view of a video is 404 (#1281)", async () => {
    await using _run = await videoRun(await pageEngine());
    const json: SiteListJson = JSON.parse(await fs.readFile(path.join(out(), await listFileIn(out())), "utf8"));
    const right = rightOf(json);
    const pages = [
      "",
      ...right.paths.series.map((series) => series.page.href),
      ...right.paths.videos.flatMap((video) => video.views.map((view) => view.href)),
    ];
    const videos = right.series.flatMap((series) => series.videos);
    const files = (await fs.readdir(out(), { recursive: true }))
      .map((file) => file.split(path.sep).join("/"))
      .filter((file) => file === "index.html" || file.endsWith("/index.html"))
      .map((file) => file.slice(0, -"index.html".length));
    expect(files.toSorted()).toEqual(pages.toSorted());
    expect(
      await statuses(
        pages.map((page) => `/${page}`),
        "GET",
      ),
    ).toEqual(Object.fromEntries(pages.map((page) => [`/${page}`, 200])));
    // Each view that a video does not have, and each path below a view: no page.
    const others = videos.flatMap((video) =>
      VIEWS.flatMap((view) => [
        ...(video.views.includes(view.name) ? [] : [`/${video.id}/${view.path}`]),
        `/${video.id}/${view.path}x/`,
      ]),
    );
    expect(others.length).toBeGreaterThan(videos.length);
    expect(await statuses(others, "GET")).toEqual(Object.fromEntries(others.map((route) => [route, 404])));
  });

  test("a path that is not a file of the site is 404: a name that is not a video, a missing asset, a missing file", async () => {
    await using _run = await videoRun(await pageEngine());
    const others = [
      "/nothing/",
      "/nothing",
      "/x.png",
      "/aula-npm/assets/index-00000000.js",
      "/isolation.jsx",
      "/a/b/c",
      // The site list has no fixed name (#1314): only `site-<hash>.json`.
      "/site.json",
    ];
    expect(await statuses(others, "GET")).toEqual(Object.fromEntries(others.map((route) => [route, 404])));
  });

  test("the server serves the weight file of the asset cache, and has no narration routes", async () => {
    await using _run = await videoRun(await pageEngine());
    // The CLI's npm package carries the build of the app (web/site/): no model file.
    expect(readdirSync(PAGE_ASSETS).filter((name) => /\.(avw|safetensors|onnx)$/.test(name))).toEqual([]);
    const response = await fetch(`${url}${servedAt(aulaVoiceWeights())}`);
    expect(response.status).toBe(200);
    const body = new Uint8Array(await response.arrayBuffer());
    expect(body.length).toBe(aulaVoiceWeights().bytes);
    expect(createHash("sha256").update(body).digest("hex")).toBe(aulaVoiceWeights().sha256);
    expect(await statuses(["/speak", "/time"], "POST")).toEqual({ "/speak": 404, "/time": 404 });
  });

  // A bare video/article path, with no trailing slash, is the same page as with one, as a static
  // host serves it; a genuinely missing path is still 404.
  test("a video path without a trailing slash serves the same page as with one", async () => {
    await using _run = await videoRun(await pageEngine());
    const video = await fetch(`${url}/start-here`);
    expect(video.status).toBe(200);
    expect(video.headers.get("content-type")).toBe("text/html; charset=utf-8");
    const videoBody = await video.text();
    expect(videoBody).toContain("<title>Start Here</title>");
    const slashed = await fetch(`${url}/start-here/`);
    expect(slashed.status).toBe(200);
    expect(await slashed.text()).toBe(videoBody);
    const queried = await fetch(`${url}/start-here?foo=bar`);
    expect(queried.status).toBe(200);
    expect(await queried.text()).toBe(videoBody);

    const article = await fetch(`${url}/start-here/article`);
    expect(article.status).toBe(200);
    expect(article.headers.get("content-type")).toBe("text/html; charset=utf-8");
    const articleBody = await article.text();
    expect(articleBody).toContain("<title>Start Here</title>");
    expect(await (await fetch(`${url}/start-here/article/`)).text()).toBe(articleBody);

    expect((await fetch(`${url}/nothing`)).status).toBe(404);
    expect((await fetch(`${url}/nothing/`)).status).toBe(404);
  });
});
