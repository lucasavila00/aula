import { expect, test } from "vitest";

import type { WorkspaceBundle } from "@beff/aula-bundle";
import type { SiteBundleJson, Video } from "@beff/aula-video";

import { siteFiles, StaleBundleError } from "./site-bundle.ts";

const BUNDLE: WorkspaceBundle = {
  name: "videos",
  code: "export default [];\n",
  map: '{"version":3,"sources":[],"mappings":""}',
};

/** The bundle's URL from the site root: `bundle-<build id>.json`, named from the entry chunk. */
const BUNDLE_URL = "bundle-0123abcd.json";

const VIDEOS: Video[] = [
  { id: "a", title: "A", sections: [], views: ["video"] },
  { id: "b", title: "B", sections: [{ id: "s", title: "S" }], views: ["video"] },
];

const RIGHT: SiteBundleJson = {
  _tag: "Right",
  right: { ...BUNDLE, title: "Videos", videos: VIDEOS, media: ["01-a/clips/demo.mp4", "02-s/03-b/my photo.png"] },
};

/** A site that serves `bundle` and two media files, by URL: the files, the URLs asked, and a
 * function that sends the event of `changes`. */
function site(bundle: SiteBundleJson | string = RIGHT) {
  const text = new TextEncoder();
  const served: Record<string, string> = {
    [BUNDLE_URL]: typeof bundle === "string" ? bundle : JSON.stringify(bundle),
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
    BUNDLE_URL,
  );
  const change = (): void => {
    for (const listener of listeners) listener();
  };
  return { files, asked, served, change };
}

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

test("the bundle and the media come from the site bundle and media/", async () => {
  const { files, asked } = site();
  expect(await files.bundle()).toEqual({ _tag: "Right", right: BUNDLE });
  expect(await files.bytes("01-a/clips/demo.mp4")).toEqual(bytes("mp4-bytes"));
  expect(await files.bytes("02-s/03-b/my photo.png")).toEqual(bytes("png-bytes"));
  expect(asked).toEqual([BUNDLE_URL, "media/01-a/clips/demo.mp4", "media/02-s/03-b/my%20photo.png"]);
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
  expect(asked).toEqual([BUNDLE_URL, "media/01-a/clips/demo.mp4"]);
});

test("a path that is not in the media list is null, with no request", async () => {
  const { files, asked } = site();
  expect(await files.bytes("01-a/missing.mp4")).toBeNull();
  expect(asked).toEqual([BUNDLE_URL]);
});

test("the listing is the site's title and videos, with no media request", async () => {
  const { files, asked } = site();
  expect(await files.listing()).toEqual({ title: "Videos", videos: VIDEOS });
  expect(asked).toEqual([BUNDLE_URL]);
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
  expect(asked).toEqual([BUNDLE_URL, "media/01-a/clips/demo.mp4", BUNDLE_URL, "media/01-a/clips/demo.mp4"]);
});

// An old bundle (#1314): a row of its list has no `views`, the field a newer build reads. The
// loader rejects it as stale — never as the TypeError that reading it gave (`n.views is undefined`).
test("an old bundle with no views is stale, for the bundle, the listing and the media", async () => {
  const old = JSON.stringify({
    _tag: "Right",
    right: {
      ...BUNDLE,
      title: "Videos",
      videos: [{ id: "a", title: "A", sections: [] }],
      media: ["01-a/clips/demo.mp4"],
    },
  });
  const { files } = site(old);
  await expect(files.listing()).rejects.toBeInstanceOf(StaleBundleError);
  await expect(files.bundle()).rejects.toBeInstanceOf(StaleBundleError);
  await expect(files.bytes("01-a/clips/demo.mp4")).rejects.toBeInstanceOf(StaleBundleError);
});

test("a bundle that is not JSON, or not the shape of a site bundle, is stale", async () => {
  for (const body of ["not json", '{"_tag":"Right"}', '{"_tag":"Right","right":{"name":"x"}}', "[]"]) {
    const files = siteFiles(
      () => Promise.resolve(bytes(body)),
      () => undefined,
      BUNDLE_URL,
    );
    await expect(files.listing()).rejects.toBeInstanceOf(StaleBundleError);
  }
});

test("a bundle whose views name no view of this build is stale", async () => {
  const future = JSON.stringify({
    _tag: "Right",
    right: {
      ...BUNDLE,
      title: "Videos",
      videos: [{ id: "a", title: "A", sections: [], views: ["hologram"] }],
      media: [],
    },
  });
  const { files } = site(future);
  await expect(files.listing()).rejects.toBeInstanceOf(StaleBundleError);
});
