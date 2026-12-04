import { expect, test } from "vitest";

import type { WorkspaceBundle } from "@beff/aula-bundle";
import type { Video } from "@beff/aula-project";

import { siteBundle } from "./site-bundle.ts";

const BUNDLE: WorkspaceBundle = {
  name: "videos",
  projects: [
    { name: "a", module: "01-a/index.ts" },
    { name: "b", module: "02-s/03-b/index.ts", section: "S" },
  ],
  code: "export default [];\n",
  map: '{"version":3,"sources":[],"mappings":""}',
};

/** The files that a site serves, by URL, and the URLs asked. */
function site(videos?: Video[]): { download: (url: string) => Promise<Uint8Array>; asked: string[] } {
  const text = new TextEncoder();
  const served: Record<string, string> = {
    "bundle.json": JSON.stringify({
      ...BUNDLE,
      ...(videos === undefined ? {} : { videos }),
      media: ["01-a/clips/demo.mp4", "02-s/03-b/my photo.png"],
    }),
    "media/01-a/clips/demo.mp4": "mp4-bytes",
    "media/02-s/03-b/my%20photo.png": "png-bytes",
  };
  const asked: string[] = [];
  return {
    asked,
    download: (url) => {
      asked.push(url);
      const body = served[url];
      return body === undefined ? Promise.reject(new Error(`404 ${url}`)) : Promise.resolve(text.encode(body));
    },
  };
}

test("the site's prebuilt bundle and media come from bundle.json and media/", async () => {
  const { download, asked } = site();
  const source = siteBundle(download);
  expect(await source.bundle()).toEqual({ _tag: "Right", right: BUNDLE });
  expect(await source.bytes("01-a/clips/demo.mp4")).toEqual(new TextEncoder().encode("mp4-bytes"));
  expect(await source.bytes("02-s/03-b/my photo.png")).toEqual(new TextEncoder().encode("png-bytes"));
  expect(asked).toEqual(["bundle.json", "media/01-a/clips/demo.mp4", "media/02-s/03-b/my%20photo.png"]);
});

test("repeated and concurrent reads of bundle.json and media download each once", async () => {
  const { download, asked } = site();
  const source = siteBundle(download);
  const [b1, b2, m1, m2] = await Promise.all([
    source.bundle(),
    source.bundle(),
    source.bytes("01-a/clips/demo.mp4"),
    source.bytes("01-a/clips/demo.mp4"),
  ]);
  expect(b1).toEqual({ _tag: "Right", right: BUNDLE });
  expect(b2).toEqual({ _tag: "Right", right: BUNDLE });
  expect(m1).toEqual(new TextEncoder().encode("mp4-bytes"));
  expect(m2).toEqual(new TextEncoder().encode("mp4-bytes"));
  expect(asked).toEqual(["bundle.json", "media/01-a/clips/demo.mp4"]);
});

test("an unlisted media path returns null with no extra request", async () => {
  const { download, asked } = site();
  const source = siteBundle(download);
  expect(await source.bytes("01-a/missing.mp4")).toBeNull();
  expect(asked).toEqual(["bundle.json"]);
});

test("videos() returns the precomputed list from bundle.json with no media requests, or null when absent", async () => {
  const precomputed: Video[] = [
    { name: "a", title: "A" },
    { name: "b", title: "B", section: "S" },
  ];
  const withVideos = site(precomputed);
  const sourceWith = siteBundle(withVideos.download);
  expect(await sourceWith.videos?.()).toEqual(precomputed);
  expect(withVideos.asked).toEqual(["bundle.json"]);

  const withoutVideos = site();
  const sourceWithout = siteBundle(withoutVideos.download);
  expect(await sourceWithout.videos?.()).toBeNull();
  expect(withoutVideos.asked).toEqual(["bundle.json"]);
});
