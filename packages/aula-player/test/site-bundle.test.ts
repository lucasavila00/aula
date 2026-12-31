import { expect, test } from "vitest";

import type { BedMix, Listing, SiteList, SiteListVideo } from "aula-engine";

import type { PageStart, PageVideo } from "../src/page-start.ts";
import { siteFiles } from "../src/site-bundle.ts";
import { FileError } from "aula-ui/crash";

/** The URL of the list: `site-<hash>.json` at the root of the site. */
const LIST_URL = "https://example.org/site/site-0123abcd.json";

/** The hosted files of the site: one from the site root, one on its host. */
const HOSTED: SiteList["hosted"] = [
  {
    url: "aula-assets/aaa/voice.bin",
    sha256: "aaa",
  },
  {
    url: "https://stems.example/bbb/stem.wav",
    sha256: "bbb",
  },
];

const VIDEOS: SiteListVideo[] = [
  {
    localId: "a",
    title: "A",
    description: "The text of a.",
    chapters: 2,
    thumbnail: "https://example.org/site/aula-mix/a2.png",
  },
  {
    localId: "b c",
    title: "B",
    description: null,
    chapters: 1,
    thumbnail: "https://example.org/site/aula-mix/b2.png",
  },
];

/** What the page lists: the URL of each picture is absolute. */
const LISTING: Listing = {
  title: "Videos",
  description: "All the videos.",
  playlists: [
    { id: "s", title: "S", description: "The playlist s.", videos: VIDEOS },
    { id: "t", title: "T", description: null, videos: [] },
  ],
  pages: true,
};

/** The mix of the music. */
const MIX: BedMix = {
  underVoiceLu: 28,
  ducksDb: { pulse: 0, piano: 0, pad: 0, bass: 0 },
  cardDuckDb: 0,
  holdSeconds: 0,
  duckLeadSeconds: 0,
  releaseDelaySeconds: 0,
  duckReleaseSeconds: 0,
};

/** The site list: the path of each picture is from the site root. */
const SITE: SiteList = {
  title: LISTING.title,
  description: LISTING.description,
  playlists: LISTING.playlists.map((playlist) => ({
    ...playlist,
    videos: playlist.videos.map((video) => ({
      ...video,
      thumbnail: video.thumbnail.replace("https://example.org/site/", ""),
    })),
  })),
  hosted: HOSTED,
  mix: MIX,
  files: [],
};

/** A site list with `listing` in place of the fields of a listing, as JSON. */
const shaped = (listing: Record<string, unknown>): string =>
  JSON.stringify({ hosted: HOSTED, mix: MIX, files: [], ...listing });

/** A listing of one playlist with the video `video`, as fields of a listing. */
const withVideo = (video: Record<string, unknown>): Record<string, unknown> => ({
  title: "Videos",
  description: null,
  playlists: [{ id: "s", title: "S", description: null, videos: [video] }],
});

/** The URL of a clip of the site. */
const CLIP = "https://example.org/site/aula-mix/ab.mp4";

/** A video of a page. */
const pageVideo = (localId: string, title: string): PageVideo => ({
  files: "https://example.org/site/aula-mix/",
  player: {
    localId,
    title,
    language: "en",
    narrator: "acme/zoey",
    voices: [],
    thumbnail: { scene: { name: "a0", bytes: 1 }, pictures: [] },
    times: { "acme/zoey": "a1" },
  },
});

/** The start of a page with the video `a`, whose browser speaks. */
const START: PageStart = {
  language: "en",
  root: "https://example.org/site/",
  videos: new Map([["a", pageVideo("a", "A")]]),
  live: { url: "https://a.example/a.avw", sha256: "0123" },
};

/** A site that serves the list `list` and a clip, by URL: the files
 * and the URLs asked. */
function site(list: SiteList | string | null | undefined, start: PageStart) {
  const text = new TextEncoder();
  const served: Record<string, string> = {
    [LIST_URL]: typeof list === "string" ? list : JSON.stringify(list),
    [CLIP]: "mp4-bytes",
  };
  const asked: string[] = [];
  const files = siteFiles(
    (url) => {
      asked.push(url);
      const body = served[url];
      return body == null ? Promise.reject(new Error(`404 ${url}`)) : Promise.resolve(text.encode(body));
    },
    start,
    list == null ? null : LIST_URL,
  );
  return { files, asked };
}

test("a clip is downloaded one time", async () => {
  const { files, asked } = site(SITE, START);
  const [one, two] = await Promise.all([files.clip(CLIP), files.clip(CLIP)]);
  expect(one).toEqual({ _tag: "Right", right: new TextEncoder().encode("mp4-bytes") });
  expect(two).toEqual(one);
  expect(asked).toEqual([CLIP]);
  const other = CLIP.replace("ab", "cd");
  const missing = await files.clip(other);
  expect(missing._tag === "Left" ? String(missing.left) : missing).toBe(`Error: 404 ${other}`);
});

test("the listing is the site's title, description and playlists, with no code and no other request", async () => {
  const { files, asked } = site(SITE, START);
  expect(await files.listing()).toEqual(LISTING);
  expect(asked).toEqual([LIST_URL]);
});

test("the page of a host lists the videos of its start now, with no request", async () => {
  const videos = new Map(START.videos);
  const { files, asked } = site(null, { ...START, videos, live: null });
  const first = { videos: [{ localId: "a", title: "A" }] };
  expect(await files.listing()).toMatchObject({ title: "A", playlists: [first] });
  videos.set("b", pageVideo("b", "B"));
  expect(await files.listing()).toMatchObject({
    title: "A",
    playlists: [first, { videos: [{ localId: "b", title: "B" }] }],
  });
  expect(files.music).toBeNull();
  expect(asked).toEqual([]);
});

test("a page whose browser does not speak has no music", () => {
  expect(site(SITE, { ...START, live: null }).files.music).toBeNull();
});

test("the music has its mix, and the absolute URL of each file by its SHA-256", async () => {
  const { files, asked } = site(SITE, START);
  const music = await files.music?.();
  expect(music?.mix).toEqual(MIX);
  expect([...(music?.stems ?? [])]).toEqual([
    ["aaa", "https://example.org/site/aula-assets/aaa/voice.bin"],
    ["bbb", "https://stems.example/bbb/stem.wav"],
  ]);
  expect(asked).toEqual([LIST_URL]);
});

test("closing the files closes their downloads", async () => {
  const { files } = site(SITE, START);
  expect(await files.listing()).toEqual(LISTING);
  await files[Symbol.asyncDispose]();
  await expect(files.listing()).rejects.toThrow("Lazy value used after its scope closed");
});

test("a list that is not JSON, or not the shape of a site list, did not load", async () => {
  for (const body of ["not json", '{"name":"x"}', "[]"]) {
    const { files } = site(body, START);
    await expect(files.listing()).rejects.toBeInstanceOf(FileError);
  }
});

// The decode is one Beff parser (`Parsers.SiteList`): a parse failure is a `FileError` with
// the parser's failures as its cause.
test("a malformed list did not load, naming the parser's failure path", async () => {
  const bodies = [
    // No count of chapters.
    [
      shaped(withVideo({ localId: "a", title: "A", description: null, thumbnail: "aula-mix/a2.png" })),
      "(playlists[0].videos[0].chapters) expected number, received: undefined",
    ],
    // `files` is not a list of strings.
    [shaped({ ...LISTING, files: [3] }), "(files[0]) expected string, received: 3"],
  ] as const;
  for (const [body, place] of bodies) {
    const { files } = site(body, START);
    await expect(files.listing()).rejects.toMatchObject({
      cause: new Error(`the site list does not match this page (${place})`),
    });
  }
});
