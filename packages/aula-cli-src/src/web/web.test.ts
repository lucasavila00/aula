import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { Capabilities } from "@beff/diy";
import { describe, expect, test } from "vitest";

import { PROVIDED_IMPORTS } from "@beff/aula-bundle";
import { AULA_VOICE_WEIGHTS, assetUrl, MUSIC_LIBRARY, SITE_ASSETS, VOICES } from "@beff/aula-narration";

/** The path of the hosted files on the server. */
const LOCAL_ASSETS = `/${SITE_ASSETS}`;
import type {
  ClockCapability,
  FsCapability,
  LogCapability,
  MusicFilesCapability,
  HostedFilesCapability,
  WatchCapability,
  WeightsCapability,
} from "../capabilities.ts";
import { openHost, serve, sitePath } from "./server.ts";

describe("aula web", () => {
  test("a URL path is the path of a file of the site: a folder is its index.html", () => {
    expect(sitePath("/")).toBe("index.html");
    expect(sitePath("/demo/")).toBe("demo/index.html");
    expect(sitePath("/media/a%20b/c.png")).toBe("media/a b/c.png");
    expect(sitePath("/media/%E0%A4%A")).toBeNull();
  });

  test("openHost maps all-interfaces binds to a loopback URL host", () => {
    expect(openHost("127.0.0.1")).toBe("127.0.0.1");
    expect(openHost("0.0.0.0")).toBe("127.0.0.1");
    expect(openHost("::")).toBe("[::1]");
    expect(openHost("[::]")).toBe("[::1]");
    expect(openHost("::1")).toBe("[::1]");
    expect(openHost("192.168.1.5")).toBe("192.168.1.5");
  });

  test("serves the files of the site: the pages, bundle.json and the media files, and 404 for each other path", async () => {
    await using rootFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-web-"));
    const root = rootFolder.path;
    await fs.mkdir(path.join(root, "01-demo", "pictures"), { recursive: true });
    await fs.writeFile(
      path.join(root, "01-demo", "index.ts"),
      'import { defineProject } from "@beff/aula";\nexport default defineProject({ id: "demo", music: false, title: "Demo", chapters: [] });\n',
    );
    await fs.writeFile(path.join(root, "01-demo", "pictures", "a.png"), "png-bytes");
    await fs.writeFile(
      path.join(root, "index.ts"),
      'import { defineSeries } from "@beff/aula";\nimport demo from "./01-demo/index.ts";\nexport default defineSeries({ id: "site", title: "Site", videos: [demo] });\n',
    );

    const lines: string[] = [];
    const watched: string[] = [];
    const stop = new AbortController();
    const capabilities = Capabilities.create<
      | ClockCapability
      | FsCapability
      | LogCapability
      | MusicFilesCapability
      | HostedFilesCapability
      | WatchCapability
      | WeightsCapability
    >({
      clock: { now: () => 0, timeout: () => new AbortController().signal },
      fs: { ...fs, existsSync, statSync, readFileSync },
      log: { out: (line) => lines.push(line), write: () => undefined, err: () => undefined },
      watch: (folder) => {
        watched.push(folder);
        return { close: () => undefined };
      },
      weights: () => Promise.resolve(new Uint8Array([1, 2])),
      musicFiles: (files) => Promise.resolve(files.map((f) => new TextEncoder().encode(`stem ${f.path}`))),
      hostedFiles: (files) => Promise.resolve(files.map((file) => new TextEncoder().encode(`voice ${file.path}`))),
    });

    const running = serve(capabilities, { root, port: 0, stop: stop.signal });
    // Wait until server prints its URL.
    while (lines.length === 0) await new Promise((r) => setTimeout(r, 10));
    const url = /http:\/\/127\.0\.0\.1:\d+/.exec(lines[0] ?? "")?.[0];
    expect(url).toBeDefined();
    try {
      const bundleRes = await fetch(`${url}/bundle.json`);
      expect(bundleRes.status).toBe(200);
      expect(bundleRes.headers.get("content-type")).toBe("application/json");
      const bundled = await bundleRes.json();
      expect(bundled).toMatchObject({
        _tag: "Right",
        right: {
          title: "Site",
          code: expect.stringContaining(JSON.stringify(PROVIDED_IMPORTS["@beff/aula"])),
          videos: [{ id: "demo", title: "Demo", sections: [] }],
          media: ["01-demo/pictures/a.png"],
        },
      });
      expect(watched).toContain(path.join(root, "01-demo"));

      // The pages: the list and the video, each with its title.
      const index = await fetch(`${url}/`);
      expect(index.headers.get("content-type")).toBe("text/html; charset=utf-8");
      expect(await index.text()).toContain("<title>Site</title>");
      expect(await (await fetch(`${url}/demo/`)).text()).toContain("<title>Demo</title>");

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
      const stem = MUSIC_LIBRARY.instruments[0]?.takes[0];
      if (!stem) throw new Error("no stem");
      const stemRes = await fetch(`${url}${assetUrl(LOCAL_ASSETS, stem)}`);
      expect(stemRes.status).toBe(200);
      expect(await stemRes.text()).toBe(`stem ${stem.path}`);
      const weightsRes = await fetch(`${url}${assetUrl(LOCAL_ASSETS, AULA_VOICE_WEIGHTS)}`);
      expect([...new Uint8Array(await weightsRes.arrayBuffer())]).toEqual([1, 2]);
      expect((await fetch(`${url}${LOCAL_ASSETS}${"0".repeat(64)}/${stem.path}`)).status).toBe(404);
      // A file of another voice (#934): each voice of the table.
      const [weights] = VOICES["phonon/maeve"].files;
      if (!weights) throw new Error("no file");
      expect(await (await fetch(`${url}${LOCAL_ASSETS}${weights.path}`)).text()).toBe(`voice ${weights.path}`);

      // Timing warnings are not a web route: use `aula check` / `aula preview`.
      expect((await fetch(`${url}/warnings`, { method: "POST", body: "[]" })).status).toBe(404);
    } finally {
      stop.abort();
      await running;
    }
  });

  test("listens on --host and prints a loopback URL when binding 0.0.0.0", async () => {
    await using rootFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-web-host-"));
    const root = rootFolder.path;
    await fs.mkdir(path.join(root, "01-demo"), { recursive: true });
    await fs.writeFile(
      path.join(root, "01-demo", "index.ts"),
      'import { defineProject } from "@beff/aula";\nexport default defineProject({ id: "demo", music: false, title: "Demo", chapters: [] });\n',
    );

    const lines: string[] = [];
    const stop = new AbortController();
    const capabilities = Capabilities.create<
      | ClockCapability
      | FsCapability
      | LogCapability
      | MusicFilesCapability
      | HostedFilesCapability
      | WatchCapability
      | WeightsCapability
    >({
      clock: { now: () => 0, timeout: () => new AbortController().signal },
      fs: { ...fs, existsSync, statSync, readFileSync },
      log: { out: (line) => lines.push(line), write: () => undefined, err: () => undefined },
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
      expect((await fetch(`${url}/bundle.json`)).status).toBe(200);
    } finally {
      stop.abort();
      await running;
    }
  });
});
