import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { Capabilities } from "@beff/diy";
import { describe, expect, test } from "vitest";

import { PROVIDED_IMPORTS } from "@beff/aula-bundle";
import type {
  ClockCapability,
  FsCapability,
  LogCapability,
  WatchCapability,
  WeightsCapability,
} from "../capabilities.ts";
import { pathParts, serve } from "./server.ts";

describe("aula web", () => {
  test("workspace paths stay inside the workspace and skip hidden files", () => {
    expect(pathParts("packages/kit/index.ts")).toEqual(["packages", "kit", "index.ts"]);
    expect(pathParts("a%20b/c.ts")).toEqual(["a b", "c.ts"]);
    expect(pathParts("../secret")).toBeNull();
    expect(pathParts("a/../../b")).toBeNull();
    expect(pathParts(".git/config")).toBeNull();
    expect(pathParts("a//b")).toBeNull();
  });

  test("serves Node-built /bundle.json, blocks raw folder routes, and serves safe /files media", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "aula-web-"));
    await fs.mkdir(path.join(root, "01-demo", "pictures"), { recursive: true });
    await fs.writeFile(
      path.join(root, "01-demo", "index.ts"),
      'import { defineProject } from "@beff/aula";\nexport default defineProject({ title: "Demo", chapters: [] });\n',
    );
    await fs.writeFile(path.join(root, "01-demo", "pictures", "a.png"), "png-bytes");

    const lines: string[] = [];
    const watched: string[] = [];
    const stop = new AbortController();
    const capabilities = Capabilities.create<
      ClockCapability | FsCapability | LogCapability | WatchCapability | WeightsCapability
    >({
      clock: { now: () => 0, timeout: () => new AbortController().signal },
      fs: { ...fs, existsSync, statSync, readFileSync },
      log: { out: (line) => lines.push(line), write: () => undefined, err: () => undefined },
      watch: (folder) => {
        watched.push(folder);
        return { close: () => undefined };
      },
      weights: () => Promise.resolve(new Uint8Array([1, 2])),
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

      // Raw folder listing and /name routes are gone.
      expect((await fetch(`${url}/folders`)).status).toBe(404);
      expect((await fetch(`${url}/name`)).status).toBe(404);

      // Timing warnings: print each text once; a rebuild with the same texts prints nothing.
      const warning =
        "warning: this move runs 3.3 s, 3.3 times its 1.0 s in Manim: it moves slowly\n" +
        "   --> 01-demo/01-slow.ts:10:7";
      const before = lines.length;
      expect(
        (
          await fetch(`${url}/warnings`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify([warning]),
          })
        ).status,
      ).toBe(204);
      expect(lines.slice(before)).toEqual([warning]);
      expect(
        (
          await fetch(`${url}/warnings`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify([warning]),
          })
        ).status,
      ).toBe(204);
      expect(lines.slice(before)).toEqual([warning]);
      const second = `${warning}\n(also another)`;
      expect(
        (
          await fetch(`${url}/warnings`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify([warning, second]),
          })
        ).status,
      ).toBe(204);
      expect(lines.slice(before)).toEqual([warning, second]);
      expect((await fetch(`${url}/warnings`, { method: "POST", body: "{}" })).status).toBe(400);
      expect((await fetch(`${url}/warnings`, { method: "POST", body: "not-json" })).status).toBe(400);
    } finally {
      stop.abort();
      await running;
      await fs.rm(root, { recursive: true, force: true });
    }
  });
});
