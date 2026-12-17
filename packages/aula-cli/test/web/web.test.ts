import { createHash } from "node:crypto";
import { readdirSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { PROVIDED_IMPORTS } from "aula-project";
import {
  AULA_VOICE_WEIGHTS,
  assetPath,
  assetUrl,
  aulaVoiceOf,
  HOSTS_ID,
  SITE_ASSETS,
  TAGGER_FILES,
  VOICES,
} from "aula-voice";
import { MUSIC_LIBRARY } from "aula-music";
import { assetCache } from "aula-voice/node";
import { appPages, type SiteBundleJson, VIEWS } from "aula-site";
import type {
  ClockCapability,
  LogCapability,
  MusicFilesCapability,
  HostedFilesCapability,
  SourceMapsCapability,
  WatchCapability,
  WeightsCapability,
} from "../../src/capabilities.ts";
import { sourceMaps } from "aula-video";
import type { FsCapability } from "aula-voice/node";
import type { EngineCapability, TexCapability, G2pCapability, TaggerCapability } from "aula-engine";
import { stillClock } from "../fixtures/clock.ts";
import { lineLog, testFs } from "../fixtures/capabilities.ts";
import { THUMBNAIL_MODULE } from "../fixtures/thumbnail-module.ts";
import { aulaVoiceWeights, hostedFileBytes, musicStemBytes } from "../../src/aula-voice.ts";
import { site } from "../../src/site.ts";
import { openHost, serve, sitePath } from "../../src/web/server.ts";
import { videoRun } from "@beff/aula";
import { nodeEngine } from "@beff/aula/node";

/** The path of the hosted files on the server. */
const LOCAL_ASSETS = `/${SITE_ASSETS}`;

/** The name of the site bundle served at `url`: `bundle-<id>.json`, `<id>` the folder of the
 * entry chunk the list page names (#1314). */
async function bundleNameAt(url: string): Promise<string> {
  const html = await (await fetch(`${url}/`)).text();
  const id = /<script type="module"[^>]*src="[^"]*assets\/([^/]+)\/index\.js"/.exec(html)?.[1];
  if (id == null) throw new Error("the list page has no entry chunk under assets/<id>/");
  return `bundle-${id}.json`;
}

/** The name of the site bundle written in `folder`: its one `bundle-<id>.json` (#1314). */
async function bundleFileIn(folder: string): Promise<string> {
  const names = (await fs.readdir(folder)).filter((name) => /^bundle-[0-9a-f]+\.json$/.test(name));
  const [name] = names;
  if (name == null || names.length !== 1) throw new Error(`no single site bundle in ${folder}`);
  return name;
}

/** Writes the `aula.json` of the root `root`, whose entry module is `entry`, and its theme module. */
async function writeRoot(root: string, entry: string): Promise<void> {
  await fs.writeFile(path.join(root, "aula.json"), JSON.stringify({ entry, theme: "./theme.ts", language: "en" }));
  await fs.writeFile(path.join(root, "theme.ts"), "export default {};\n");
}

describe("aula web", () => {
  test("a URL path is the path of a file of the site: a folder is its index.html", async () => {
    await using run = await videoRun(await nodeEngine());
    expect(sitePath("/")).toBe("index.html");
    expect(sitePath("/demo/")).toBe("demo/index.html");
    expect(sitePath("/media/a%20b/c.png")).toBe("media/a b/c.png");
    expect(sitePath("/media/%E0%A4%A")).toBeNull();
  });

  test("openHost maps all-interfaces binds to a loopback URL host", async () => {
    await using run = await videoRun(await nodeEngine());
    expect(openHost("127.0.0.1")).toBe("127.0.0.1");
    expect(openHost("0.0.0.0")).toBe("127.0.0.1");
    expect(openHost("::")).toBe("[::1]");
    expect(openHost("[::]")).toBe("[::1]");
    expect(openHost("::1")).toBe("[::1]");
    expect(openHost("192.168.1.5")).toBe("192.168.1.5");
  });

  test("serves the files of the site: the pages, the site bundle and the media files, and 404 for each other path", async () => {
    await using run = await videoRun(await nodeEngine());
    await using rootFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-web-"));
    const root = rootFolder.path;
    await fs.mkdir(path.join(root, "01-demo", "pictures"), { recursive: true });
    await fs.writeFile(
      path.join(root, "01-demo", "index.ts"),
      'import { AulaVideo, m, say } from "@beff/aula";\nimport a from "./pictures/a.png";\nexport const picture = a;\nexport default AulaVideo({ thumbnail: () => import("./thumbnail.ts"), id: "demo", music: false, title: say`Demo`, chapters: [] });\n',
    );
    await fs.writeFile(path.join(root, "01-demo", "thumbnail.ts"), THUMBNAIL_MODULE);
    // The imported picture is a media file of the site.
    await fs.writeFile(path.join(root, "01-demo", "pictures", "a.png"), "png-bytes");
    await writeRoot(root, "./index.ts");
    await fs.writeFile(
      path.join(root, "index.ts"),
      'import { AulaSeries } from "@beff/aula";\nimport demo from "./01-demo/index.ts";\nexport default AulaSeries({ id: "site", title: "Site", videos: [demo] });\n',
    );

    const lines: string[] = [];
    const watched: string[] = [];
    /** The paths of the hosted files that the server asked for. */
    const hosted: string[] = [];
    const stop = new AbortController();
    const capabilities = Capabilities.create<
      | EngineCapability
      | TexCapability
      | ClockCapability
      | FsCapability
      | LogCapability
      | MusicFilesCapability
      | HostedFilesCapability
      | SourceMapsCapability
      | WatchCapability
      | WeightsCapability
      | G2pCapability
      | TaggerCapability
    >({
      ...nodeEngine(),
      sourceMaps: sourceMaps(),
      clock: stillClock,
      fs: testFs,
      log: lineLog(lines, null),
      watch: (folder) => {
        watched.push(folder);
        return { close: () => undefined };
      },
      weights: () => Promise.resolve(new Uint8Array([1, 2])),
      musicFiles: (files) => Promise.resolve(files.map((f) => new TextEncoder().encode(`stem ${f.path}`))),
      hostedFiles: (files) => {
        hosted.push(...files.map((file) => file.path));
        return Promise.resolve(files.map((file) => new TextEncoder().encode(`voice ${file.path}`)));
      },
    });

    const running = serve(capabilities, { root, port: 0, stop: stop.signal });
    // Wait until server prints its URL.
    while (lines.length === 0) await new Promise((r) => setTimeout(r, 10));
    const url = /http:\/\/127\.0\.0\.1:\d+/.exec(lines[0] ?? "")?.[0];
    expect(url).toBeDefined();
    try {
      const bundleRes = await fetch(`${url}/${await bundleNameAt(url ?? "")}`);
      expect(bundleRes.status).toBe(200);
      expect(bundleRes.headers.get("content-type")).toBe("application/json");
      const bundled = await bundleRes.json();
      expect(bundled).toMatchObject({
        _tag: "Right",
        right: {
          root: "series",
          title: "Site",
          code: expect.stringMatching(/^code\//),
          series: [
            { id: "site", title: "Site", videos: [{ id: "demo", title: "Demo", description: null, chapters: 0 }] },
          ],
          media: ["01-demo/pictures/a.png"],
        },
      });
      expect(watched).toContain(path.join(root, "01-demo"));
      // The entry file of the code, which imports the packages of this build.
      const code = await fetch(`${url}/${String(Reflect.get(Object(Reflect.get(Object(bundled), "right")), "code"))}`);
      expect(code.headers.get("content-type")).toBe("text/javascript");
      const text = await code.text();
      expect(text).toMatch(/from "\.\.\/assets\/[^/]+\/aula\.js"/);
      expect(text).not.toContain(PROVIDED_IMPORTS["@beff/aula"]);

      // The pages: the list and the video, each with its title.
      const index = await fetch(`${url}/`);
      expect(index.headers.get("content-type")).toBe("text/html; charset=utf-8");
      expect(await index.text()).toContain("<title>Site</title>");
      expect(await (await fetch(`${url}/demo/`)).text()).toContain("<title>Demo</title>");
      // A root series has no page of a series.
      expect((await fetch(`${url}/site/`)).status).toBe(404);

      // The media files of the list, and no other file of the folder.
      const mediaRes = await fetch(`${url}/media/01-demo/pictures/a.png`);
      expect(mediaRes.status).toBe(200);
      expect(mediaRes.headers.get("content-type")).toBe("image/png");
      expect(await mediaRes.text()).toBe("png-bytes");
      for (const other of [
        "/media/01-demo/index.ts",
        "/media/.git/config",
        "/media/..%2Fsecret",
        "/nothing/",
        "/x.png",
      ]) {
        expect((await fetch(`${url}${other}`)).status).toBe(404);
      }

      // The weight file and a stem of the pinned music library, from the asset cache, at
      // `/aula-assets/<sha256>/<file>`; no other path there.
      const stem = MUSIC_LIBRARY.tracks["major-125"].instruments[0]?.takes[0];
      if (!stem) throw new Error("no stem");
      const stemRes = await fetch(`${url}${assetUrl(LOCAL_ASSETS, stem)}`);
      expect(stemRes.status).toBe(200);
      expect(await stemRes.text()).toBe(`stem ${stem.path}`);
      const weightsRes = await fetch(`${url}${assetUrl(LOCAL_ASSETS, AULA_VOICE_WEIGHTS)}`);
      expect([...new Uint8Array(await weightsRes.arrayBuffer())]).toEqual([1, 2]);
      expect((await fetch(`${url}${LOCAL_ASSETS}${"0".repeat(64)}/${stem.path}`)).status).toBe(404);
      // The pt-BR and es weight files (#1645), at the URL the page asks for.
      for (const language of ["pt-BR", "es"] as const) {
        const { file } = aulaVoiceOf(language);
        const res = await fetch(`${url}${assetUrl(LOCAL_ASSETS, file)}`);
        expect(res.status).toBe(200);
        expect(await res.text()).toBe(`voice ${assetPath(file)}`);
      }
      // A file of another voice (#934): each voice of the table.
      const [weights] = VOICES["phonon/maeve"].files;
      if (!weights) throw new Error("no file");
      expect(await (await fetch(`${url}${LOCAL_ASSETS}${weights.path}`)).text()).toBe(`voice ${weights.path}`);

      // An en root: no file of a tagger, and the server asks the asset cache for none.
      const taggerFiles = [...Object.values(TAGGER_FILES["pt-BR"]), ...Object.values(TAGGER_FILES.es)];
      for (const file of taggerFiles) expect((await fetch(`${url}${LOCAL_ASSETS}${file.path}`)).status).toBe(404);
      expect(hosted.filter((file) => taggerFiles.some((tagger) => tagger.path === file))).toEqual([]);

      // Timing warnings are not a web route: use `aula check` / `aula preview`.
      expect((await fetch(`${url}/warnings`, { method: "POST", body: "[]" })).status).toBe(404);
    } finally {
      stop.abort();
      await running;
    }
  });

  test("listens on --host and prints a loopback URL when binding 0.0.0.0", async () => {
    await using run = await videoRun(await nodeEngine());
    await using rootFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-web-host-"));
    const root = rootFolder.path;
    await fs.mkdir(path.join(root, "01-demo"), { recursive: true });
    await fs.writeFile(
      path.join(root, "01-demo", "index.ts"),
      'import { AulaVideo, m, say } from "@beff/aula";\nexport default AulaVideo({ thumbnail: () => import("./thumbnail.ts"), id: "demo", music: false, title: say`Demo`, chapters: [] });\n',
    );
    await fs.writeFile(path.join(root, "01-demo", "thumbnail.ts"), THUMBNAIL_MODULE);
    await writeRoot(root, "./01-demo/index.ts");

    const lines: string[] = [];
    const stop = new AbortController();
    const capabilities = Capabilities.create<
      | EngineCapability
      | TexCapability
      | ClockCapability
      | FsCapability
      | LogCapability
      | MusicFilesCapability
      | HostedFilesCapability
      | SourceMapsCapability
      | WatchCapability
      | WeightsCapability
      | G2pCapability
      | TaggerCapability
    >({
      ...nodeEngine(),
      sourceMaps: sourceMaps(),
      clock: stillClock,
      fs: testFs,
      log: lineLog(lines, null),
      watch: () => ({ close: () => undefined }),
      weights: () => Promise.resolve(new Uint8Array([1, 2])),
      musicFiles: (files) => Promise.resolve(files.map((f) => new TextEncoder().encode(`stem ${f.path}`))),
      hostedFiles: (files) => Promise.resolve(files.map((file) => new TextEncoder().encode(`voice ${file.path}`))),
    });

    const running = serve(capabilities, { root, port: 0, host: "0.0.0.0", stop: stop.signal });
    while (lines.length === 0) await new Promise((r) => setTimeout(r, 10));
    expect(lines[0]).toMatch(/open http:\/\/127\.0\.0\.1:\d+\/ in a browser \(listening on 0\.0\.0\.0\)/);
    const url = /http:\/\/127\.0\.0\.1:\d+/.exec(lines[0] ?? "")?.[0];
    expect(url).toBeDefined();
    try {
      expect((await fetch(`${url}/${await bundleNameAt(url ?? "")}`)).status).toBe(200);
    } finally {
      stop.abort();
      await running;
    }
  });

  test("prints each change that it sees: the files of a video, a video added, a new order, a video removed", async () => {
    await using run = await videoRun(await nodeEngine());
    await using rootFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-web-changes-"));
    const root = rootFolder.path;
    /** Writes the video `id` in the folder `folder`; its `index.ts` imports `intro.ts`. */
    const video = async (folder: string, id: string): Promise<void> => {
      await fs.mkdir(path.join(root, folder), { recursive: true });
      await fs.writeFile(path.join(root, folder, "intro.ts"), `export const intro = "${id}";\n`);
      await fs.writeFile(
        path.join(root, folder, "index.ts"),
        `import { AulaVideo, m, say } from "@beff/aula";\nimport { intro } from "./intro.ts";\nexport const words = intro;\nexport default AulaVideo({ thumbnail: () => import("./thumbnail.ts"), id: "${id}", music: false, title: say\`Video ${id}\`, chapters: [] });\n`,
      );
      await fs.writeFile(path.join(root, folder, "thumbnail.ts"), THUMBNAIL_MODULE);
    };
    /** Writes the series of the root with the videos of `folders`, in that order. */
    const series = (folders: readonly string[]): Promise<void> =>
      fs.writeFile(
        path.join(root, "index.ts"),
        'import { AulaSeries } from "@beff/aula";\n' +
          folders.map((folder, i) => `import v${String(i)} from "./${folder}/index.ts";\n`).join("") +
          `export default AulaSeries({ id: "site", title: "Site", videos: [${folders.map((_, i) => `v${String(i)}`).join(", ")}] });\n`,
      );
    await video("01-one", "one");
    await video("02-two", "two");
    await series(["01-one", "02-two"]);
    await writeRoot(root, "./index.ts");

    const lines: string[] = [];
    let timers: AbortController[] = [];
    let changed: ((file: string) => void) | undefined | null;
    const stop = new AbortController();
    const capabilities = Capabilities.create<
      | EngineCapability
      | TexCapability
      | ClockCapability
      | FsCapability
      | LogCapability
      | MusicFilesCapability
      | HostedFilesCapability
      | SourceMapsCapability
      | WatchCapability
      | WeightsCapability
      | G2pCapability
      | TaggerCapability
    >({
      ...nodeEngine(),
      sourceMaps: sourceMaps(),
      clock: {
        ...stillClock,
        timeout: () => {
          const controller = new AbortController();
          timers.push(controller);
          return controller.signal;
        },
      },
      fs: testFs,
      log: lineLog(lines, lines),
      watch: (_folder, listener) => {
        changed = listener;
        return { close: () => undefined };
      },
      weights: () => Promise.resolve(new Uint8Array([1, 2])),
      musicFiles: () => Promise.resolve([]),
      hostedFiles: () => Promise.resolve([]),
    });

    const running = serve(capabilities, { root, port: 0, stop: stop.signal });
    while (lines.length === 0) await new Promise((r) => setTimeout(r, 10));
    const url = /http:\/\/127\.0\.0\.1:\d+/.exec(lines[0] ?? "")?.[0];
    if (url == null) throw new Error(`aula web printed no URL: ${lines.join("\n")}`);
    const bundle = await bundleNameAt(url);
    /** The files `files` change, the quiet time passes, and the server makes its files again: the
     * lines that it printed. */
    const change = async (...files: string[]): Promise<string[]> => {
      expect((await fetch(`${url}/${bundle}`, { method: "HEAD" })).status).toBe(200);
      const start = lines.length;
      for (const file of files) changed?.(path.join(root, file));
      const due = timers;
      timers = [];
      for (const controller of due) controller.abort();
      expect((await fetch(`${url}/${bundle}`, { method: "HEAD" })).status).toBe(200);
      return lines.slice(start);
    };
    try {
      await fs.writeFile(path.join(root, "01-one", "intro.ts"), 'export const intro = "one, again";\n');
      expect(await change("01-one/intro.ts", "01-one/intro.ts")).toEqual(["aula web: one changed: intro.ts"]);

      await video("03-three", "three");
      await series(["01-one", "02-two", "03-three"]);
      expect(await change("03-three", "index.ts")).toEqual([
        "aula web: video added: three",
        "aula web: changed, no video uses it: index.ts",
      ]);

      await series(["02-two", "01-one", "03-three"]);
      expect(await change("index.ts")).toEqual([
        "aula web: the list of videos changed: order",
        "aula web: changed, no video uses it: index.ts",
      ]);

      await series(["02-two", "01-one"]);
      await fs.rm(path.join(root, "03-three"), { recursive: true });
      expect(await change("index.ts", "03-three")).toEqual([
        "aula web: video removed: three",
        "aula web: changed, no video uses it: index.ts",
      ]);
    } finally {
      stop.abort();
      await running;
    }
  }, 30_000);
});

/** The example projects: `aula web` in fixtures. */
const FIXTURES = fileURLToPath(new URL("../../../../fixtures", import.meta.url));
/** The built page of the CLI's npm package (aula-player builds it). */
const PAGE_ASSETS = fileURLToPath(new URL("../../web/site/assets/", import.meta.url));
/** The asset cache: the server gets the weight file there, as the CLI does. */
const CACHE = assetCache(process.env, os.homedir());
/** The element of the hosts of a page: the one part of a page that differs from `aula site`. */
const HOSTS = new RegExp(`<script id="${HOSTS_ID}"[^>]*>[^<]*</script>`);

/** The path of `file` (a path of a site) as a URL path. */
const urlOf = (file: string): string => `/${file.split("/").map(encodeURIComponent).join("/")}`;

// `aula web` in fixtures, as a browser or `curl` gets it (ADR 04): the routes, the headers, and the
// files, which are the files of `aula site` in fixtures. The files of the asset cache are real.
describe("aula web in fixtures", () => {
  const lines: string[] = [];
  const stop = new AbortController();
  let running: Promise<void> | undefined | null;
  let url = "";
  let written: fs.DisposableTempDir | undefined | null;
  /** The folder of `aula site` in fixtures. */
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

  // It builds the site of fixtures two times (esbuild and the engine), for `aula site` and for the
  // server: more than the default 10 seconds of a hook on a CI runner.
  beforeAll(async () => {
    const base = Capabilities.create<
      EngineCapability | TexCapability | FsCapability | LogCapability | G2pCapability | TaggerCapability
    >({
      ...nodeEngine(),
      fs: testFs,
      log: lineLog(lines, lines),
    });
    const capabilities = Capabilities.extend(
      base,
      Capabilities.create<
        | EngineCapability
        | TexCapability
        | ClockCapability
        | MusicFilesCapability
        | HostedFilesCapability
        | SourceMapsCapability
        | WatchCapability
        | WeightsCapability
        | G2pCapability
        | TaggerCapability
      >({
        ...nodeEngine(),
        sourceMaps: sourceMaps(),
        clock: stillClock,
        watch: () => ({ close: () => undefined }),
        weights: () => aulaVoiceWeights(base, fetch, CACHE, "en"),
        musicFiles: (files) => musicStemBytes(base, fetch, CACHE, files),
        hostedFiles: (files) => hostedFileBytes(base, fetch, CACHE, files),
      }),
    );
    written = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-web-fixtures-"));
    if (!(await site(capabilities, { folder: FIXTURES, out: written.path, base: null }))) {
      throw new Error(`aula site in fixtures failed: ${lines.join("\n")}`);
    }
    running = serve(capabilities, { root: FIXTURES, port: 0, stop: stop.signal });
    const start = lines.length;
    while (lines.length === start) await new Promise((r) => setTimeout(r, 10));
    const open = /http:\/\/127\.0\.0\.1:\d+/.exec(lines.at(-1) ?? "")?.[0];
    if (open == null) throw new Error(`aula web printed no URL: ${lines.join("\n")}`);
    url = open;
    // The server makes its files once, at its start: the tests wait for them here.
    const bundle = await fetch(`${url}/${await bundleNameAt(url)}`, { method: "HEAD" });
    if (!bundle.ok) throw new Error(`aula web: the site bundle is HTTP ${String(bundle.status)}: ${lines.join("\n")}`);
  }, 60_000);

  afterAll(async () => {
    stop.abort();
    await running;
    await written?.[Symbol.asyncDispose]();
  });

  test("each file of the site of fixtures has the same bytes on aula web, apart from the hosts of the pages", async () => {
    await using run = await videoRun(await nodeEngine());
    const paths = (await fs.readdir(out(), { recursive: true }))
      .filter((file) => statSync(path.join(out(), file)).isFile())
      .map((file) => file.split(path.sep).join("/"));
    expect(paths).toContain("index.html");
    expect(paths.filter((name) => /^bundle-[0-9a-f]+\.json$/.test(name))).toEqual([await bundleFileIn(out())]);
    /** How the served file compares with the written file. */
    const compare = async (file: string): Promise<string> => {
      const response = await fetch(`${url}${urlOf(file)}`);
      if (response.status !== 200) return `HTTP ${String(response.status)}`;
      const served = Buffer.from(await response.arrayBuffer());
      const own = await fs.readFile(path.join(out(), ...file.split("/")));
      // A static page has no hosts: its bytes are the same.
      if (!file.endsWith(".html") || !HOSTS.test(own.toString("utf8")))
        return served.equals(own) ? "same" : "other bytes";
      const page = (bytes: Buffer): string => bytes.toString("utf8").replace(HOSTS, "");
      if (!HOSTS.test(served.toString("utf8"))) return "no hosts";
      return page(served) === page(own) ? "same" : "other bytes";
    };
    const results: Record<string, string> = {};
    for (const file of paths) results[file] = await compare(file);
    expect(results).toEqual(Object.fromEntries(paths.map((file) => [file, "same"])));
  });

  test("the list page and the page of each video are HTML, with their titles and Open Graph tags", async () => {
    await using run = await videoRun(await nodeEngine());
    const index = await fetch(`${url}/`);
    expect(index.status).toBe(200);
    expect(index.headers.get("content-type")).toBe("text/html; charset=utf-8");
    const html = await index.text();
    expect(html).toContain("<title>Aula fixtures</title>");
    // The splash is in the HTML and its style is inline: neither waits for a file.
    expect(html).toContain('id="splash"');
    expect(html).toMatch(/<style>[^<]*#splash\{/);
    const video = await fetch(`${url}/start-here/`);
    expect(video.status).toBe(200);
    expect(video.headers.get("content-type")).toBe("text/html; charset=utf-8");
    const page = await video.text();
    expect(page).toContain("<title>Start Here</title>");
    expect(page).toContain('<meta property="og:title" content="Start Here" />');
    expect(page).toContain('<meta property="og:description" content="A dot appears." />');
    expect(page).toContain('<base href="../" />');
    // The article of a video (#1281): the same app page, with the title of the article; it has no
    // data file (#1283: it reads the loaded video). A video with no article has neither.
    const article = await fetch(`${url}/start-here/article/`);
    expect(article.status).toBe(200);
    expect(article.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(await article.text()).toContain("<title>Start Here · Article</title>");
    expect(
      await statuses(["/start-here/article.json", "/next-steps/article/", "/next-steps/article.json"], "GET"),
    ).toEqual({
      "/start-here/article.json": 404,
      "/next-steps/article/": 404,
      "/next-steps/article.json": 404,
    });
  });

  // The Markdown of a video (#1263) and `llms.txt`: the same bytes as `aula site` writes (the
  // test above compares each file), served as Markdown and plain text.
  test("the Markdown of a video and llms.txt are served as Markdown and plain text (#1263)", async () => {
    await using run = await videoRun(await nodeEngine());
    const markdown = await fetch(`${url}/start-here/index.md`);
    expect(markdown.status).toBe(200);
    expect(markdown.headers.get("content-type")).toBe("text/markdown; charset=utf-8");
    expect(await markdown.text()).toBe("# Start Here\n\n## 1. A dot appears\n\nA dot appears.\n");
    const list = await fetch(`${url}/llms.txt`);
    expect(list.status).toBe(200);
    expect(list.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(await list.text()).toContain("- [Start Here](start-here/index.md)\n");
    expect((await fetch(`${url}/next-steps/index.md`)).status).toBe(404);
  });

  test("the site bundle is JSON with the workspace; each media file of its list is served, and no other file of the folder", async () => {
    await using run = await videoRun(await nodeEngine());
    const response = await fetch(`${url}/${await bundleNameAt(url)}`);
    expect(response.headers.get("content-type")).toBe("application/json");
    const json: SiteBundleJson = JSON.parse(await response.text());
    if (json._tag === "Left") throw new Error("the site bundle of fixtures has diagnostics");
    const { name, title, media } = json.right;
    expect({ name, title }).toEqual({ name: "fixtures", title: "Aula fixtures" });
    expect(media).toContain("embed-clip/clips/demo.mp4");
    expect(media).toContain("kit-logo/logo-kit/brand/logo.svg");
    const listed = media.map((file) => urlOf(`media/${file}`));
    expect(await statuses(listed, "HEAD")).toEqual(Object.fromEntries(listed.map((route) => [route, 200])));
    const others = ["/media/embed-clip/index.ts", "/media/.git/config", "/media/..%2Fexamples%2Fpackage.json"];
    expect(await statuses(others, "GET")).toEqual(Object.fromEntries(others.map((route) => [route, 404])));
  });

  test("the app pages of the site are the pages of its views (`appPages`), on aula site and on aula web; each other path of a view of a video is 404 (#1281)", async () => {
    await using run = await videoRun(await nodeEngine());
    const json: SiteBundleJson = JSON.parse(await fs.readFile(path.join(out(), await bundleFileIn(out())), "utf8"));
    if (json._tag === "Left") throw new Error("the site bundle of fixtures has diagnostics");
    const pages = appPages(json.right).map((page) => page.path);
    const videos = json.right.series.flatMap((series) => series.videos);
    const files = (await fs.readdir(out(), { recursive: true }))
      .map((file) => file.split(path.sep).join("/"))
      .filter((file) => file.endsWith(".html"))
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
    await using run = await videoRun(await nodeEngine());
    const others = [
      "/nothing/",
      "/nothing",
      "/x.png",
      "/assets/00000000/index.js",
      "/isolation.jsx",
      "/a/b/c",
      // The site bundle has no fixed name (#1314): only `bundle-<id>.json`, from the entry chunk.
      "/bundle.json",
    ];
    expect(await statuses(others, "GET")).toEqual(Object.fromEntries(others.map((route) => [route, 404])));
  });

  test("each answer has the headers of cross-origin isolation (#933): the page is isolated on its first load", async () => {
    await using run = await videoRun(await nodeEngine());
    const script = /<script type="module"[^>]*src="([^"]+)"/.exec(await (await fetch(`${url}/`)).text())?.[1];
    if (script == null) throw new Error("the list page has no module script");
    const bundleId = script.replace(/^\.\//, "").split("/").at(-2);
    const routes = [
      "/",
      "/start-here/",
      `/bundle-${bundleId ?? ""}.json`,
      `/${script.replace(/^\.?\//, "")}`,
      "/nothing/",
    ];
    const isolation: Record<string, (string | null | undefined)[]> = {};
    for (const route of routes) {
      const { headers } = await fetch(`${url}${route}`);
      isolation[route] = [
        "cross-origin-opener-policy",
        "cross-origin-embedder-policy",
        "cross-origin-resource-policy",
      ].map((name) => headers.get(name));
    }
    expect(isolation).toEqual(
      Object.fromEntries(routes.map((route) => [route, ["same-origin", "require-corp", "same-origin"]])),
    );
  });

  test("the server serves the weight file of the asset cache, and has no narration routes", async () => {
    await using run = await videoRun(await nodeEngine());
    // The CLI's npm package carries the build of the app (web/site/): no model file.
    expect(readdirSync(PAGE_ASSETS).filter((name) => /\.(avw|safetensors|onnx)$/.test(name))).toEqual([]);
    const response = await fetch(`${url}${assetUrl(`/${SITE_ASSETS}`, AULA_VOICE_WEIGHTS)}`);
    expect(response.status).toBe(200);
    const body = new Uint8Array(await response.arrayBuffer());
    expect(body.length).toBe(AULA_VOICE_WEIGHTS.bytes);
    expect(createHash("sha256").update(body).digest("hex")).toBe(AULA_VOICE_WEIGHTS.sha256);
    expect(await statuses(["/speak", "/time"], "POST")).toEqual({ "/speak": 404, "/time": 404 });
  });

  // A bare video/article path, with no trailing slash, is the same page as with one, as a static
  // host serves it; a genuinely missing path is still 404.
  test("a video path without a trailing slash serves the same page as with one", async () => {
    await using run = await videoRun(await nodeEngine());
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
    expect(articleBody).toContain("<title>Start Here · Article</title>");
    expect(await (await fetch(`${url}/start-here/article/`)).text()).toBe(articleBody);

    expect((await fetch(`${url}/nothing`)).status).toBe(404);
    expect((await fetch(`${url}/nothing/`)).status).toBe(404);
  });
});
