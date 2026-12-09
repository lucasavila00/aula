import { expect, test } from "vitest";

import type { WorkspaceBundle } from "@beff/aula-bundle";
import type { SiteBundleJson, Video } from "@beff/aula-project";

import { siteFiles } from "./site-bundle.ts";

const BUNDLE: WorkspaceBundle = {
  name: "videos",
  projects: [
    { name: "a", module: "01-a/index.ts" },
    { name: "b", module: "02-s/03-b/index.ts", section: "S" },
  ],
  code: "export default [];\n",
  map: '{"version":3,"sources":[],"mappings":""}',
};

const VIDEOS: Video[] = [
  { name: "a", title: "A" },
  { name: "b", title: "B", section: "S" },
];

const RIGHT: SiteBundleJson = {
  _tag: "Right",
  right: { ...BUNDLE, title: "Videos", videos: VIDEOS, media: ["01-a/clips/demo.mp4", "02-s/03-b/my photo.png"] },
};

/** A site that serves `bundle` and two media files, by URL: the files, the URLs asked, and a
 * function that sends the event of `changes`. */
function site(bundle: SiteBundleJson = RIGHT) {
  const text = new TextEncoder();
  const served: Record<string, string> = {
    "bundle.json": JSON.stringify(bundle),
    "media/01-a/clips/demo.mp4": "mp4-bytes",
    "media/02-s/03-b/my%20photo.png": "png-bytes",
  };
  const asked: string[] = [];
  const listeners: (() => void)[] = [];
  const files = siteFiles(
    (url) => {
      asked.push(url);
      const body = served[url];
      return body === undefined ? Promise.reject(new Error(`404 ${url}`)) : Promise.resolve(text.encode(body));
    },
    (url, message) => {
      expect(url).toBe("changes");
      listeners.push(message);
    },
  );
  const change = (): void => {
    for (const listener of listeners) listener();
  };
  return { files, asked, served, change };
}

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

test("the bundle and the media come from bundle.json and media/", async () => {
  const { files, asked } = site();
  expect(await files.bundle()).toEqual({ _tag: "Right", right: BUNDLE });
  expect(await files.bytes("01-a/clips/demo.mp4")).toEqual(bytes("mp4-bytes"));
  expect(await files.bytes("02-s/03-b/my photo.png")).toEqual(bytes("png-bytes"));
  expect(asked).toEqual(["bundle.json", "media/01-a/clips/demo.mp4", "media/02-s/03-b/my%20photo.png"]);
});

test("repeated and concurrent reads download each file one time", async () => {
  const { files, asked } = site();
  const [b1, b2, m1, m2] = await Promise.all([
    files.bundle(),
    files.bundle(),
    files.bytes("01-a/clips/demo.mp4"),
    files.bytes("01-a/clips/demo.mp4"),
  ]);
  expect(b1).toEqual({ _tag: "Right", right: BUNDLE });
  expect(b2).toEqual(b1);
  expect(m1).toEqual(m2);
  expect(asked).toEqual(["bundle.json", "media/01-a/clips/demo.mp4"]);
});

test("a path that is not in the media list is null, with no request", async () => {
  const { files, asked } = site();
  expect(await files.bytes("01-a/missing.mp4")).toBeNull();
  expect(asked).toEqual(["bundle.json"]);
});

test("the listing is the site's title and videos, with no media request", async () => {
  const { files, asked } = site();
  expect(await files.listing()).toEqual({ title: "Videos", videos: VIDEOS });
  expect(asked).toEqual(["bundle.json"]);
});

test("diagnostics: the bundle is the Left, with no listing and no media", async () => {
  const left: SiteBundleJson = { _tag: "Left", left: [{ severity: "error", message: "bad", stack: [], related: [] }] };
  const { files } = site(left);
  expect(await files.bundle()).toEqual(left);
  expect(await files.listing()).toBeNull();
  expect(await files.bytes("01-a/clips/demo.mp4")).toBeNull();
});

test("after a change event, the files download again", async () => {
  const { files, asked, served, change } = site();
  let changes = 0;
  files.watch(() => {
    changes += 1;
  });
  expect(await files.bytes("01-a/clips/demo.mp4")).toEqual(bytes("mp4-bytes"));
  served["media/01-a/clips/demo.mp4"] = "new-bytes";
  change();
  expect(changes).toBe(1);
  expect(await files.bytes("01-a/clips/demo.mp4")).toEqual(bytes("new-bytes"));
  expect(asked).toEqual(["bundle.json", "media/01-a/clips/demo.mp4", "bundle.json", "media/01-a/clips/demo.mp4"]);
});
