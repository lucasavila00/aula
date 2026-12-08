import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { Capabilities } from "@beff/diy";
import { describe, expect, test } from "vitest";

import { PROVIDED_IMPORTS } from "@beff/aula-bundle";
import { AULA_VOICE_WEIGHTS, assetUrl, LOCAL_ASSETS, MUSIC_LIBRARY, VOICES } from "@beff/aula-narration";
import type {
  ClockCapability,
  FsCapability,
  LogCapability,
  MusicFilesCapability,
  HostedFilesCapability,
  WatchCapability,
  WeightsCapability,
} from "../capabilities.ts";
import { openHost, pathParts, serve } from "./server.ts";

describe("aula web", () => {
  test("workspace paths stay inside the workspace and skip hidden files", () => {
    expect(pathParts("packages/kit/index.ts")).toEqual(["packages", "kit", "index.ts"]);
    expect(pathParts("a%20b/c.ts")).toEqual(["a b", "c.ts"]);
    expect(pathParts("../secret")).toBeNull();
    expect(pathParts("a/../../b")).toBeNull();
    expect(pathParts(".git/config")).toBeNull();
    expect(pathParts("a//b")).toBeNull();
  });

  test("openHost maps all-interfaces binds to a loopback URL host", () => {
    expect(openHost("127.0.0.1")).toBe("127.0.0.1");
    expect(openHost("0.0.0.0")).toBe("127.0.0.1");
    expect(openHost("::")).toBe("[::1]");
    expect(openHost("[::]")).toBe("[::1]");
    expect(openHost("::1")).toBe("[::1]");
    expect(openHost("192.168.1.5")).toBe("192.168.1.5");
  });

  test("serves Node-built /bundle.json, blocks raw folder routes, and serves safe /files media", async () => {
    await using rootFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-web-"));
    const root = rootFolder.path;
    await fs.mkdir(path.join(root, "01-demo", "pictures"), { recursive: true });
    await fs.writeFile(
      path.join(root, "01-demo", "index.ts"),
      'import { defineProject } from "@beff/aula";\nexport default defineProject({ music: false, title: "Demo", chapters: [] });\n',
    );
    await fs.writeFile(path.join(root, "01-demo", "pictures", "a.png"), "png-bytes");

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
      const bundled = await bundleRes.json();
      expect(bundled).toMatchObject({
        _tag: "Right",
        right: {
          projects: [{ name: "demo", module: "01-demo/index.ts" }],
          code: expect.stringContaining(JSON.stringify(PROVIDED_IMPORTS["@beff/aula"])),
        },
      });
      expect(watched).toContain(path.join(root, "01-demo"));

      // Media route works for files inside root, rejects hidden / traversal.
      const mediaRes = await fetch(`${url}/files/01-demo/pictures/a.png`);
      expect(mediaRes.status).toBe(200);
      expect(await mediaRes.text()).toBe("png-bytes");
      expect((await fetch(`${url}/files/.git/config`)).status).toBe(404);
      expect((await fetch(`${url}/files/..%2Fsecret`)).status).toBe(404);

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

      // Raw folder listing and /name routes are gone.
      expect((await fetch(`${url}/folders`)).status).toBe(404);
      expect((await fetch(`${url}/name`)).status).toBe(404);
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
      'import { defineProject } from "@beff/aula";\nexport default defineProject({ music: false, title: "Demo", chapters: [] });\n',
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
