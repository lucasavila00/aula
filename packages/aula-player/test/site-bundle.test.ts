import { expect, test } from "vitest";

import type { Listing, NarrationCatalog, SiteList, SitePaths, Video } from "aula-engine";

import type { PageHost } from "../src/host-data.ts";
import { siteFiles } from "../src/site-bundle.ts";
import { manifestText } from "./fixtures/manifest.ts";
import { FileError } from "aula-ui/crash";

/** The version of aula of the page. */
const AULA = "0.34.0";

/** The list's URL from the site root: `site-<hash>.json`, as the page's data names it. */
const LIST_URL = "site-0123abcd.json";

/** The site root. */
const ROOT = new URL("https://example.org/site/");

/** The videos of the site and the folder of each bundle. */
const BUNDLES = {
  aula: AULA,
  videos: [
    { id: "a", bundle: "a/", manifest: "aula-bundle-0a1b2c3d.json" },
    { id: "b c", bundle: "b%20c/", manifest: "aula-bundle-4e5f6a7b.json" },
  ],
};

/** The paths of the site: the folder of the bundle of each video, and two hosted files: one from
 * the site root, one on its host. */
const PATHS: SitePaths = {
  series: [],
  videos: BUNDLES.videos.map((video) => ({ ...video, views: [] })),
  hosted: [
    {
      path: "aaa/voice.bin",
      url: "aula-assets/aaa/voice.bin",
      key: "aula-voice/aaa/voice.bin",
      bytes: 3,
      sha256: "aaa",
    },
    {
      path: "bbb/stem.wav",
      url: "https://stems.example/bbb/stem.wav",
      key: "aula-ost/bbb/stem.wav",
      bytes: 4,
      sha256: "bbb",
    },
  ],
};

const VIDEOS: Video[] = [
  { id: "a", title: "A", description: "The text of a.", chapters: 2, views: ["video"] },
  { id: "b", title: "B", description: null, chapters: 1, views: ["video", "article"] },
];

const LISTING: Listing = {
  root: "library",
  title: "Videos",
  description: "All the videos.",
  series: [
    { id: "s", title: "S", description: "The series s.", videos: VIDEOS },
    { id: "t", title: "T", description: null, videos: [] },
  ],
};

/** The engine's catalog of the bundle: no language and no voice here. */
const CATALOG: NarrationCatalog = {
  languages: [],
  voices: [],
  sampleRate: 24_000,
  fps: 60,
  frameSeconds: 1 / 60,
  sentenceWords: 22,
  textModels: [],
  tracks: [],
  mix: {
    underVoiceLu: 0,
    ducksDb: { pulse: 0, piano: 0, pad: 0, bass: 0 },
    cardDuckDb: 0,
    holdSeconds: 0,
    duckLeadSeconds: 0,
    releaseDelaySeconds: 0,
    duckReleaseSeconds: 0,
  },
};

const SITE: SiteList = {
  ...LISTING,
  paths: PATHS,
  catalog: CATALOG,
  files: [],
};

/** A site list with `listing` in place of the fields of a listing, as JSON. */
const shaped = (listing: Record<string, unknown>): string =>
  JSON.stringify({ paths: PATHS, catalog: CATALOG, files: [], ...listing });

/** A listing of one series with the video `video`, as fields of a listing. */
const withVideo = (video: Record<string, unknown>): Record<string, unknown> => ({
  root: "series",
  title: "Videos",
  description: null,
  series: [{ id: "s", title: "S", description: null, videos: [video] }],
});

/** A site that serves the list `list` and a file of the bundle of each video, by URL: the files
 * and the URLs asked. */
function site(list: SiteList | string, host: Promise<PageHost | null | undefined>, only?: string | null | undefined) {
  const text = new TextEncoder();
  const served: Record<string, string> = {
    [LIST_URL]: typeof list === "string" ? list : JSON.stringify(list),
    "a/aula-bundle-0a1b2c3d.json": manifestText({ media: { "clips/demo.mp4": "media/clips/demo.mp4" } }),
    "a/media/clips/demo.mp4": "mp4-bytes",
    "b%20c/media/my%20photo.png": "png-bytes",
  };
  const asked: string[] = [];
  const files = siteFiles(
    (url) => {
      asked.push(url);
      const body = served[url];
      return body == null ? Promise.reject(new Error(`404 ${url}`)) : Promise.resolve(text.encode(body));
    },
    LIST_URL,
    AULA,
    ROOT,
    host,
    only,
  );
  return { files, asked };
}

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

test("the videos and the folder of each bundle come from the site list, and a file of a bundle from its folder", async () => {
  const { files, asked } = site(SITE, Promise.resolve(null));
  expect(await files.videos()).toEqual(BUNDLES);
  expect(await files.file("a", "media/clips/demo.mp4")).toEqual({ _tag: "Right", right: bytes("mp4-bytes") });
  expect(await files.file("b c", "media/my photo.png")).toEqual({ _tag: "Right", right: bytes("png-bytes") });
  // The code is not downloaded here: the build worker imports its files.
  expect(asked).toEqual([LIST_URL, "a/media/clips/demo.mp4", "b%20c/media/my%20photo.png"]);
});

test("a file that a scene imports is the file that the manifest of the bundle names", async () => {
  const { files, asked } = site(SITE, Promise.resolve(null));
  expect(await files.media("a", "clips/demo.mp4")).toEqual({ _tag: "Right", right: bytes("mp4-bytes") });
  expect(asked).toEqual([LIST_URL, "a/aula-bundle-0a1b2c3d.json", "a/media/clips/demo.mp4"]);
  // The error names the path of the author.
  const missing = await files.media("a", "clips/other.mp4");
  expect(missing._tag === "Left" ? String(missing.left) : missing).toBe(
    "Error: the bundle of the video a has no file clips/other.mp4",
  );
});

test("repeated and concurrent reads download each file one time", async () => {
  const { files, asked } = site(SITE, Promise.resolve(null));
  const [b1, b2, m1, m2] = await Promise.all([
    files.videos(),
    files.videos(),
    files.file("a", "media/clips/demo.mp4"),
    files.file("a", "media/clips/demo.mp4"),
  ]);
  expect(b1).toEqual(BUNDLES);
  expect(b2).toEqual(b1);
  expect(m1).toEqual(m2);
  expect(asked).toEqual([LIST_URL, "a/media/clips/demo.mp4"]);
});

test("a file of a video that the site does not have, or that its folder does not have, is a Left", async () => {
  const { files } = site(SITE, Promise.resolve(null));
  const other = await files.file("z", "code/a.js");
  expect(other._tag === "Left" ? String(other.left) : other).toBe("Error: the site has no video z");
  const missing = await files.file("a", "media/missing.mp4");
  expect(missing._tag === "Left" ? String(missing.left) : missing).toBe("Error: 404 a/media/missing.mp4");
});

test("the listing is the site's root, title, description and series, with no code and no media request", async () => {
  const { files, asked } = site(SITE, Promise.resolve(null));
  expect(await files.listing()).toEqual(LISTING);
  expect(asked).toEqual([LIST_URL]);
});

test("a page of one video has the site of that video: its root is the video, and it has no other", async () => {
  const { files, asked } = site(SITE, Promise.resolve(null), "a");
  expect(await files.listing()).toEqual({
    root: "video",
    title: "A",
    description: "The text of a.",
    series: [{ ...LISTING.series[0], videos: [VIDEOS[0]] }],
  });
  expect(await files.videos()).toEqual({ aula: AULA, videos: [BUNDLES.videos[0]] });
  const other = await files.file("b c", "media/my photo.png");
  expect(other._tag === "Left" ? String(other.left) : other).toBe("Error: the site has no video b c");
  expect(asked).toEqual([LIST_URL]);
  const missing = site(SITE, Promise.resolve(null), "z");
  await expect(missing.files.listing()).rejects.toThrow("the site has no video z");
});

test("a hosted file's URL is found by its SHA-256 in the paths of the list, absolute from the site root", async () => {
  const { files, asked } = site(SITE, Promise.resolve(null));
  expect(await files.hostedUrl({ name: "voice.bin", sha256: "aaa" })).toBe(
    "https://example.org/site/aula-assets/aaa/voice.bin",
  );
  expect(await files.hostedUrl({ name: "stem.wav", sha256: "bbb" })).toBe("https://stems.example/bbb/stem.wav");
  // A file that the site does not host is an error that names it: there is no other place.
  await expect(files.hostedUrl({ name: "other.bin", sha256: "ccc" })).rejects.toThrow(
    "the site has no hosted file other.bin (ccc)",
  );
  expect(asked).toEqual([LIST_URL]);
});

test("with host data, a hosted file's URL is the cdn of the host data and its key", async () => {
  const host: PageHost = {
    app: "https://videos.example",
    cdn: "https://media.example/aula-cdn/",
    narration: {
      videos: { "two-columns": { narrator: "phonon/zoey", preNarrators: ["phonon/zoey"] } },
      cueFolder: "https://media.example/s/x/aula-cue/",
    },
  };
  const { files } = site(SITE, Promise.resolve(host));
  expect(await files.host()).toBe(host);
  expect(await files.hostedUrl({ name: "voice.bin", sha256: "aaa" })).toBe(
    "https://media.example/aula-cdn/aula-voice/aaa/voice.bin",
  );
  expect(await files.hostedUrl({ name: "stem.wav", sha256: "bbb" })).toBe(
    "https://media.example/aula-cdn/aula-ost/bbb/stem.wav",
  );
});

test("closing the files closes their downloads", async () => {
  const { files } = site(SITE, Promise.resolve(null));
  expect(await files.listing()).toEqual(LISTING);
  await files[Symbol.asyncDispose]();
  await expect(files.listing()).rejects.toThrow("Lazy value used after its scope closed");
});

// An old list (#1314, #1642): a flat list of `videos` with their sections, and no `series`, the
// field a newer build reads. It is a file that did not load, never a TypeError of reading it.
test("an old list with videos and no series did not load, for the videos, the listing and the files", async () => {
  const old = JSON.stringify({
    title: "Videos",
    videos: [{ id: "a", title: "A", sections: [], views: ["video"] }],
    media: ["01-a/clips/demo.mp4"],
  });
  const { files } = site(old, Promise.resolve(null));
  await expect(files.listing()).rejects.toBeInstanceOf(FileError);
  await expect(files.videos()).rejects.toBeInstanceOf(FileError);
  const read = await files.file("a", "media/clips/demo.mp4");
  expect(read._tag).toBe("Left");
  expect(read._tag === "Left" ? read.left : undefined).toBeInstanceOf(FileError);
});

test("a list that is not JSON, or not the shape of a site list, did not load", async () => {
  for (const body of ["not json", '{"name":"x"}', "[]"]) {
    const files = siteFiles(() => Promise.resolve(bytes(body)), LIST_URL, AULA, ROOT, Promise.resolve(null), null);
    await expect(files.listing()).rejects.toBeInstanceOf(FileError);
  }
});

test("a list whose views name no view of this build did not load", async () => {
  const future = shaped(withVideo({ id: "a", title: "A", description: null, chapters: 1, views: ["hologram"] }));
  const { files } = site(future, Promise.resolve(null));
  await expect(files.listing()).rejects.toBeInstanceOf(FileError);
});

// The decode is one Beff parser (`Parsers.SiteList`): a parse failure is a `FileError` with
// the parser's failures as its cause.
test("a malformed list did not load, naming the parser's failure path", async () => {
  const bodies = [
    // No `views`: the field a newer build reads.
    [
      shaped(withVideo({ id: "a", title: "A", description: null, chapters: 1 })),
      "(series[0].videos[0].views) expected array, received: undefined",
    ],
    // A view this build does not have.
    [
      shaped(withVideo({ id: "a", title: "A", description: null, chapters: 1, views: ["hologram"] })),
      '(series[0].videos[0].views[0]) expected one of "article", "slides", "video"..., received: "hologram"',
    ],
    // No count of chapters.
    [
      shaped(withVideo({ id: "a", title: "A", description: null, views: ["video"] })),
      "(series[0].videos[0].chapters) expected number, received: undefined",
    ],
    // A root that is not a library, a series or a video.
    [
      shaped({ root: "shelf", title: "Videos", description: null, series: [] }),
      '(root) expected one of "library", "series", "video"..., received: "shelf"',
    ],
    // `files` is not a list of strings.
    [shaped({ ...LISTING, files: [3] }), "(files[0]) expected string, received: 3"],
  ] as const;
  for (const [body, place] of bodies) {
    const files = siteFiles(() => Promise.resolve(bytes(body)), LIST_URL, AULA, ROOT, Promise.resolve(null), null);
    await expect(files.listing()).rejects.toMatchObject({
      cause: new Error(`the site list does not match this page (${place})`),
    });
  }
});
