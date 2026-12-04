import { describe, expect, test } from "vitest";

import type { BundleResult } from "aula-app";

import { httpFiles } from "./files.ts";

const BUNDLE: BundleResult = {
  _tag: "Right",
  right: {
    name: "videos",
    projects: [{ name: "a", module: "01-a/index.ts" }],
    code: "export default [];\n",
    map: "",
  },
};

/** An `aula web` server in memory: its prebuilt bundle and media files. */
const server = (bundle: BundleResult, files: Record<string, string>) => {
  const asked: string[] = [];
  const fetch = (url: string): Promise<Response> => {
    asked.push(url);
    const path = decodeURIComponent(url);
    if (path === "/bundle.json") return Promise.resolve(Response.json(bundle));
    if (path.startsWith("/files/") && path.slice(7) in files) {
      return Promise.resolve(new Response(files[path.slice(7)]));
    }
    return Promise.resolve(new Response("Not found", { status: 404 }));
  };
  return { asked, fetch };
};

describe("the Node build's files", () => {
  test("reads the prebuilt bundle, media files and change events over the server's routes", async () => {
    const { asked, fetch } = server(BUNDLE, { "a b/photo.png": "png" });
    const sent: (() => void)[] = [];
    const files = httpFiles(fetch, (url, message) => {
      expect(url).toBe("/changes");
      sent.push(message);
    }).files();
    expect(await files?.bundle()).toEqual(BUNDLE);
    expect(files?.source).toBeUndefined();
    expect(await files?.bytes("a b/photo.png")).toEqual(new TextEncoder().encode("png"));
    expect(await files?.bytes("missing.mp4")).toBeNull();
    expect(asked).toEqual(["/bundle.json", "/files/a%20b/photo.png", "/files/missing.mp4"]);
    let changes = 0;
    files?.watch(() => {
      changes++;
    });
    for (const send of sent) {
      send();
      send();
    }
    expect(changes).toBe(2);
  });
});
