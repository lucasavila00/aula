import { expect, test } from "vitest";

import type { Listing, NarrationCatalog, SiteList, Video } from "aula-engine";
import type { BundleManifest } from "aula-engine/site";

import { siteFiles } from "../src/site-bundle.ts";
import { FileError } from "aula-ui/crash";

/** The list's URL from the site root: `site-<hash>.json`, as the page's data names it. */
const LIST_URL = "site-0123abcd.json";

/** The site root. */
const ROOT = new URL("https://example.org/site/");

/** The hosted files of the site: one from the site root, one on its host. */
const HOSTED: SiteList["hosted"] = [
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
];

const VIDEOS: Video[] = [
  {
    id: "a",
    title: "A",
    description: "The text of a.",
    chapters: 2,
    bundle: "a/",
    manifest: "aula-bundle-0a1b2c3d.json",
  },
  {
    id: "b c",
    title: "B",
    description: null,
    chapters: 1,
    bundle: "b%20c/",
    manifest: "aula-bundle-4e5f6a7b.json",
  },
];

const LISTING: Listing = {
  root: "library",
  title: "Videos",
  description: "All the videos.",
  playlists: [
    { id: "s", title: "S", description: "The playlist s.", videos: VIDEOS },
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
  hosted: HOSTED,
  catalog: CATALOG,
  files: [],
};

/** A site list with `listing` in place of the fields of a listing, as JSON. */
const shaped = (listing: Record<string, unknown>): string =>
  JSON.stringify({ hosted: HOSTED, catalog: CATALOG, files: [], ...listing });

/** A listing of one playlist with the video `video`, as fields of a listing. */
const withVideo = (video: Record<string, unknown>): Record<string, unknown> => ({
  root: "playlist",
  title: "Videos",
  description: null,
  playlists: [{ id: "s", title: "S", description: null, videos: [video] }],
});

/** The manifest of the bundle of a video, whose clip `path` is the file `file`. */
const manifestText = (path: string, file: string): string =>
  JSON.stringify({
    aula: "0.34.0",
    id: "demo",
    title: "Demo",
    description: null,
    language: "en",
    narrator: "aula/george",
    prebuiltVoices: ["aula/george"],
    music: null,
    chapters: 1,
    media: { [path]: file },
    files: [],
  } satisfies BundleManifest);

/** What the data of the page says of the saved files. */
const SAVED = { videos: {}, mixFolder: "aula-mix/" };

/** A site that serves the list `list` and a clip of each video, by URL: the files
 * and the URLs asked. */
function site(list: SiteList | string, only: string | null | undefined) {
  const text = new TextEncoder();
  const served: Record<string, string> = {
    [LIST_URL]: typeof list === "string" ? list : JSON.stringify(list),
    "a/aula-bundle-0a1b2c3d.json": manifestText("clips/demo.mp4", "media/clips/demo.mp4"),
    "a/media/clips/demo.mp4": "mp4-bytes",
    "b%20c/aula-bundle-4e5f6a7b.json": manifestText("my photo.png", "media/my photo.png"),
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
    ROOT,
    () => Promise.resolve(SAVED),
    only,
  );
  return { files, asked };
}

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

test("a file that a scene imports is the file that the manifest of the bundle names, downloaded one time", async () => {
  const { files, asked } = site(SITE, null);
  const [one, two] = await Promise.all([files.media("a", "clips/demo.mp4"), files.media("a", "clips/demo.mp4")]);
  expect(one).toEqual({ _tag: "Right", right: bytes("mp4-bytes") });
  expect(two).toEqual(one);
  expect(asked).toEqual([LIST_URL, "a/aula-bundle-0a1b2c3d.json", "a/media/clips/demo.mp4"]);
  expect(await files.media("b c", "my photo.png")).toEqual({ _tag: "Right", right: bytes("png-bytes") });
  // The error names the path of the author.
  const missing = await files.media("a", "clips/other.mp4");
  expect(missing._tag === "Left" ? String(missing.left) : missing).toBe(
    "Error: the bundle of the video a has no file clips/other.mp4",
  );
  const other = await files.media("z", "clips/demo.mp4");
  expect(other._tag === "Left" ? String(other.left) : other).toBe("Error: the site has no video z");
});

test("the listing is the site's root, title, description and playlists, with no code and no media request", async () => {
  const { files, asked } = site(SITE, null);
  expect(await files.listing()).toEqual(LISTING);
  expect(asked).toEqual([LIST_URL]);
});

test("a page of one video has the site of that video: its root is the video, and it has no other", async () => {
  const { files, asked } = site(SITE, "a");
  expect(await files.listing()).toEqual({
    root: "video",
    title: "A",
    description: "The text of a.",
    playlists: [{ ...LISTING.playlists[0], videos: [VIDEOS[0]] }],
  });
  const other = await files.media("b c", "my photo.png");
  expect(other._tag === "Left" ? String(other.left) : other).toBe("Error: the site has no video b c");
  expect(asked).toEqual([LIST_URL]);
  const missing = site(SITE, "z");
  await expect(missing.files.listing()).rejects.toThrow("the site has no video z");
});

test("the hosted files are in a map by their SHA-256, each URL absolute from the site root", async () => {
  const { files, asked } = site(SITE, null);
  expect([...(await files.hosted())]).toEqual([
    ["aaa", "https://example.org/site/aula-assets/aaa/voice.bin"],
    ["bbb", "https://stems.example/bbb/stem.wav"],
  ]);
  expect(asked).toEqual([LIST_URL]);
});

test("closing the files closes their downloads", async () => {
  const { files } = site(SITE, null);
  expect(await files.listing()).toEqual(LISTING);
  await files[Symbol.asyncDispose]();
  await expect(files.listing()).rejects.toThrow("Lazy value used after its scope closed");
});

test("a list that is not JSON, or not the shape of a site list, did not load", async () => {
  for (const body of ["not json", '{"name":"x"}', "[]"]) {
    const { files } = site(body, null);
    await expect(files.listing()).rejects.toBeInstanceOf(FileError);
  }
});

// The decode is one Beff parser (`Parsers.SiteList`): a parse failure is a `FileError` with
// the parser's failures as its cause.
test("a malformed list did not load, naming the parser's failure path", async () => {
  const bodies = [
    // No count of chapters.
    [
      shaped(
        withVideo({ id: "a", title: "A", description: null, bundle: "a/", manifest: "aula-bundle-0a1b2c3d.json" }),
      ),
      "(playlists[0].videos[0].chapters) expected number, received: undefined",
    ],
    // A root that is not a library, a playlist or a video.
    [
      shaped({ root: "shelf", title: "Videos", description: null, playlists: [] }),
      '(root) expected one of "library", "playlist", "video"..., received: "shelf"',
    ],
    // `files` is not a list of strings.
    [shaped({ ...LISTING, files: [3] }), "(files[0]) expected string, received: 3"],
  ] as const;
  for (const [body, place] of bodies) {
    const { files } = site(body, null);
    await expect(files.listing()).rejects.toMatchObject({
      cause: new Error(`the site list does not match this page (${place})`),
    });
  }
});
