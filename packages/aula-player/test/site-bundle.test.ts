import { expect, test } from "vitest";

import type { NarrationCatalog, SitePaths } from "aula-engine";
import type { Listing, SiteBundle, SiteBundleJson, Video } from "aula-site";

import type { BuiltWorkspace } from "../src/capabilities.ts";
import { siteFiles, StaleBundleError } from "../src/site-bundle.ts";

/** The entry file of the code of the workspace, from the site root. */
const CODE_URL = "code/videos-0123abcd.js";

const BUNDLE: BuiltWorkspace = { name: "videos", entry: CODE_URL };

/** The bundle's URL from the site root: `bundle-<build id>.json`, as the page's data names it. */
const BUNDLE_URL = "bundle-0123abcd.json";

/** The site root. */
const ROOT = new URL("https://example.org/site/");

/** The paths of the site, with two hosted files: one from the site root, one on its host. */
const PATHS: SitePaths = {
  bundle: BUNDLE_URL,
  series: [],
  videos: [],
  hosted: [
    { path: "aaa/voice.bin", url: "aula-assets/aaa/voice.bin", bytes: 3, sha256: "aaa" },
    { path: "bbb/stem.wav", url: "https://stems.example/bbb/stem.wav", bytes: 4, sha256: "bbb" },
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
  sentenceWords: 22,
  defaultVoice: "",
  taggers: [],
  tracks: [],
  mix: {
    levelDb: 0,
    ducksDb: { pulse: 0, piano: 0, pad: 0, bass: 0 },
    cardDuckDb: 0,
    holdSeconds: 0,
    duckLeadSeconds: 0,
    releaseDelaySeconds: 0,
    duckReleaseSeconds: 0,
  },
};

const SITE: SiteBundle = {
  name: BUNDLE.name,
  ...LISTING,
  code: CODE_URL,
  media: ["01-a/clips/demo.mp4", "02-s/03-b/my photo.png"],
  paths: PATHS,
  catalog: CATALOG,
  files: [],
};

const RIGHT: SiteBundleJson = { _tag: "Right", right: SITE };

/** A bundle with `right` in place of the fields of a listing, as JSON. */
const shaped = (right: Record<string, unknown>): string =>
  JSON.stringify({
    _tag: "Right",
    right: { name: BUNDLE.name, code: CODE_URL, media: [], paths: PATHS, catalog: CATALOG, files: [], ...right },
  });

/** A listing of one series with the video `video`, as `right` of a bundle. */
const withVideo = (video: Record<string, unknown>): Record<string, unknown> => ({
  root: "series",
  title: "Videos",
  description: null,
  series: [{ id: "s", title: "S", description: null, videos: [video] }],
});

/** A site that serves `bundle` and two media files, by URL: the files, the URLs asked, and a
 * function that sends the event of `changes`. */
function site(bundle: SiteBundleJson | string) {
  const text = new TextEncoder();
  const served: Record<string, string> = {
    [BUNDLE_URL]: typeof bundle === "string" ? bundle : JSON.stringify(bundle),
    "media/01-a/clips/demo.mp4": "mp4-bytes",
    "media/02-s/03-b/my%20photo.png": "png-bytes",
  };
  const asked: string[] = [];
  const listeners: (() => Promise<void>)[] = [];
  const files = siteFiles(
    (url) => {
      asked.push(url);
      const body = served[url];
      return body == null ? Promise.reject(new Error(`404 ${url}`)) : Promise.resolve(text.encode(body));
    },
    (url, message) => {
      expect(url).toBe("changes");
      listeners.push(message);
    },
    BUNDLE_URL,
    ROOT,
  );
  const change = async (): Promise<void> => {
    await Promise.all(listeners.map((listener) => listener()));
  };
  return { files, asked, served, change };
}

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

test("the bundle (the path of its entry file) and the media come from the site bundle and media/", async () => {
  const { files, asked } = site(RIGHT);
  expect(await files.bundle()).toEqual({ _tag: "Right", right: BUNDLE });
  expect(await files.bytes("01-a/clips/demo.mp4")).toEqual({ _tag: "Right", right: bytes("mp4-bytes") });
  expect(await files.bytes("02-s/03-b/my photo.png")).toEqual({ _tag: "Right", right: bytes("png-bytes") });
  // The code is not downloaded here: the build worker imports its files.
  expect(asked).toEqual([BUNDLE_URL, "media/01-a/clips/demo.mp4", "media/02-s/03-b/my%20photo.png"]);
});

test("repeated and concurrent reads download each file one time", async () => {
  const { files, asked } = site(RIGHT);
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
  const { files, asked } = site(RIGHT);
  expect(await files.bytes("01-a/missing.mp4")).toEqual({ _tag: "Right", right: null });
  expect(asked).toEqual([BUNDLE_URL]);
});

test("the listing is the site's root, title, description and series, with no code and no media request", async () => {
  const { files, asked } = site(RIGHT);
  expect(await files.listing()).toEqual({ _tag: "Right", right: LISTING });
  expect(asked).toEqual([BUNDLE_URL]);
});

test("diagnostics: the bundle and the listing are the Left, with no media and no paths", async () => {
  const left: SiteBundleJson = { _tag: "Left", left: [{ severity: "error", message: "bad", stack: [], related: [] }] };
  const { files } = site(left);
  expect(await files.bundle()).toEqual(left);
  expect(await files.listing()).toEqual(left);
  expect(await files.bytes("01-a/clips/demo.mp4")).toEqual({ _tag: "Right", right: null });
  await expect(files.paths()).rejects.toThrow("the site bundle has diagnostics: it has no paths");
  await expect(files.hostedUrl({ name: "voice.bin", sha256: "aaa" })).rejects.toThrow(
    "the site has no hosted file voice.bin (aaa)",
  );
});

test("the paths are the bundle's, and a hosted file's URL is found by its SHA-256, absolute from the site root", async () => {
  const { files, asked } = site(RIGHT);
  expect(await files.paths()).toEqual(PATHS);
  expect(await files.hostedUrl({ name: "voice.bin", sha256: "aaa" })).toBe(
    "https://example.org/site/aula-assets/aaa/voice.bin",
  );
  expect(await files.hostedUrl({ name: "stem.wav", sha256: "bbb" })).toBe("https://stems.example/bbb/stem.wav");
  // A file that the site does not host is an error that names it: there is no other place.
  await expect(files.hostedUrl({ name: "other.bin", sha256: "ccc" })).rejects.toThrow(
    "the site has no hosted file other.bin (ccc)",
  );
  expect(asked).toEqual([BUNDLE_URL]);
});

test("after a change event, the files download again", async () => {
  const { files, asked, served, change } = site(RIGHT);
  let changes = 0;
  files.watch(() => {
    changes += 1;
  });
  expect(await files.bytes("01-a/clips/demo.mp4")).toEqual({ _tag: "Right", right: bytes("mp4-bytes") });
  served["media/01-a/clips/demo.mp4"] = "new-bytes";
  await change();
  expect(changes).toBe(1);
  expect(await files.bytes("01-a/clips/demo.mp4")).toEqual({ _tag: "Right", right: bytes("new-bytes") });
  expect(asked).toEqual([BUNDLE_URL, "media/01-a/clips/demo.mp4", BUNDLE_URL, "media/01-a/clips/demo.mp4"]);
});

test("closing the files closes their downloads", async () => {
  const { files } = site(RIGHT);
  expect(await files.listing()).toEqual({ _tag: "Right", right: LISTING });
  await files[Symbol.asyncDispose]();
  await expect(files.listing()).rejects.toThrow("Lazy value used after its scope closed");
});

// An old bundle (#1314, #1642): a flat list of `videos` with their sections, and no `series`, the
// field a newer build reads. The loader rejects it as stale, never as a TypeError of reading it.
test("an old bundle with videos and no series is stale, for the bundle, the listing and the media", async () => {
  const old = JSON.stringify({
    _tag: "Right",
    right: {
      ...BUNDLE,
      title: "Videos",
      videos: [{ id: "a", title: "A", sections: [], views: ["video"] }],
      media: ["01-a/clips/demo.mp4"],
    },
  });
  const { files } = site(old);
  await expect(files.listing()).rejects.toBeInstanceOf(StaleBundleError);
  await expect(files.bundle()).rejects.toBeInstanceOf(StaleBundleError);
  const read = await files.bytes("01-a/clips/demo.mp4");
  expect(read._tag).toBe("Left");
  expect(read._tag === "Left" ? read.left : undefined).toBeInstanceOf(StaleBundleError);
});

test("a bundle that is not JSON, or not the shape of a site bundle, is stale", async () => {
  for (const body of ["not json", '{"_tag":"Right"}', '{"_tag":"Right","right":{"name":"x"}}', "[]"]) {
    const files = siteFiles(
      () => Promise.resolve(bytes(body)),
      () => undefined,
      BUNDLE_URL,
      ROOT,
    );
    await expect(files.listing()).rejects.toBeInstanceOf(StaleBundleError);
  }
});

test("a bundle whose views name no view of this build is stale", async () => {
  const future = shaped(withVideo({ id: "a", title: "A", description: null, chapters: 1, views: ["hologram"] }));
  const { files } = site(future);
  await expect(files.listing()).rejects.toBeInstanceOf(StaleBundleError);
});

// The decode is one Beff parser (`Parsers.KeptSiteBundleJson`): a parse failure throws
// `StaleBundleError` (the reload behavior), with the parser's failures as its place.
test("a malformed bundle is stale, naming the parser's failure path", async () => {
  const bodies = [
    // No `views`: the field a newer build reads.
    [
      shaped(withVideo({ id: "a", title: "A", description: null, chapters: 1 })),
      "(right.series[0].videos[0].views) expected array, received: undefined",
    ],
    // A view this build does not have.
    [
      shaped(withVideo({ id: "a", title: "A", description: null, chapters: 1, views: ["hologram"] })),
      '(right.series[0].videos[0].views[0]) expected one of "article", "slides", "video"..., received: "hologram"',
    ],
    // No count of chapters.
    [
      shaped(withVideo({ id: "a", title: "A", description: null, views: ["video"] })),
      "(right.series[0].videos[0].chapters) expected number, received: undefined",
    ],
    // A root that is not a library, a series or a video.
    [
      shaped({ root: "shelf", title: "Videos", description: null, series: [] }),
      '(right.root) expected one of "library", "series", "video"..., received: "shelf"',
    ],
    // `media` is not a list of strings (was `right.media`).
    [shaped({ ...LISTING, media: [3] }), "(right.media[0]) expected string, received: 3"],
    // `includeDrafts` is not a boolean (was `right.includeDrafts`).
    [
      shaped({ ...LISTING, includeDrafts: "yes" }),
      '(right.includeDrafts) Failed to decode one of (expected nullish value | expected boolean), received: "yes"',
    ],
    // A `Left` whose diagnostic has no stack list (was `left`).
    [
      JSON.stringify({ _tag: "Left", left: [{ severity: "error", message: "bad", stack: {}, related: [] }] }),
      "(left[0].stack) expected array, received: Object",
    ],
    // No `_tag` discriminator (was `_tag`).
    ['{"right":{}}', 'expected discriminator key "_tag", received: Object'],
  ] as const;
  for (const [body, place] of bodies) {
    const files = siteFiles(
      () => Promise.resolve(bytes(body)),
      () => undefined,
      BUNDLE_URL,
      ROOT,
    );
    await expect(files.listing()).rejects.toThrow(new StaleBundleError(place));
  }
});

test("`includeDrafts` absent stays absent, and present passes through the bundle", async () => {
  const absent = site(RIGHT);
  expect(await absent.files.bundle()).toEqual({ _tag: "Right", right: BUNDLE });

  const present = site(JSON.stringify({ _tag: "Right", right: { ...SITE, includeDrafts: true } }));
  expect(await present.files.bundle()).toEqual({ _tag: "Right", right: { ...BUNDLE, includeDrafts: true } });
});

// #1466: `null` and absent are the same absent value in the bundle JSON: `includeDrafts`
// given as `null` parses like an omitted one, and a diagnostic whose optional fields are
// `null` passes like one that omits them (no stale-bundle reload for either).
test("`includeDrafts` as null is absent, and null diagnostic fields parse like absent ones", async () => {
  const withNull = site(JSON.stringify({ _tag: "Right", right: { ...SITE, includeDrafts: null } }));
  expect(await withNull.files.bundle()).toEqual({ _tag: "Right", right: { ...BUNDLE, includeDrafts: null } });
  expect(await withNull.files.listing()).toEqual({ _tag: "Right", right: LISTING });

  const left = site(
    JSON.stringify({
      _tag: "Left",
      left: [
        {
          severity: "error",
          code: null,
          message: "bad",
          location: null,
          source: null,
          stack: [],
          hint: null,
          related: [],
        },
      ],
    }),
  );
  const bundle = await left.files.bundle();
  expect(bundle._tag).toBe("Left");
  // The null spellings of absent fields read absent after the decode, like omitted ones.
  const diagnostic = bundle._tag === "Left" ? bundle.left[0] : undefined;
  expect(diagnostic?.location ?? "absent").toBe("absent");
  expect(diagnostic?.hint ?? "absent").toBe("absent");
  expect(diagnostic?.code ?? "absent").toBe("absent");
  expect(await left.files.listing()).toEqual(bundle);
});

test("a Left with full diagnostics passes; fields the parser does not know are dropped", async () => {
  const left = {
    _tag: "Left",
    left: [
      {
        severity: "warning",
        code: "some-code",
        message: "bad",
        location: { file: "index.ts", line: 1, col: 2 },
        source: "index.ts",
        stack: [{ function: "f", location: { file: "index.ts", line: 1, col: 1 } }],
        hint: "fix it",
        related: [{ label: "here", location: { file: "index.ts", line: 3, col: 4 } }],
        extra: "dropped",
      },
    ],
  };
  const { files } = site(JSON.stringify(left));
  const expected = {
    _tag: "Left",
    left: [
      {
        severity: "warning",
        code: "some-code",
        message: "bad",
        location: { file: "index.ts", line: 1, col: 2 },
        source: "index.ts",
        stack: [{ function: "f", location: { file: "index.ts", line: 1, col: 1 } }],
        hint: "fix it",
        related: [{ label: "here", location: { file: "index.ts", line: 3, col: 4 } }],
      },
    ],
  };
  expect(await files.bundle()).toEqual(expected);
  expect(await files.listing()).toEqual(expected);
});
