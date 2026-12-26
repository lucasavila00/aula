// The files of the page: the site list at the site root and the media of each video, as `aula build` writes them (ADR 04).
// The page's data names the site list
// (`PageData.list`, src/page-data.ts): its name has the hash of its content, so a page never reads a
// list of another build (#1314). The list is a `SiteList` of aula-engine: what the site lists (its
// title, its playlists and their videos), the folder and the
// manifest of the bundle of each video, the hosted files of the site and the catalog.
//
// The scenes, the times and the sounds of a video are files that the data of the page names (`FilesLike.saved`). The files
// that its scenes import (a clip) are in the folder of the video: its manifest gives the file of each path of the
// repository. The page finds a hosted file in the list (`hosted`), by its SHA-256: a site whose browser does not speak
// lists none.
//
// The list comes from a host, so it is not data this build wrote: it is validated here, at the
// load boundary. A list that does not decode, or whose shape is not the shape this build reads,
// is a file of the site that did not load (`FileError`).

import { printErrors } from "@beff/client";
import { Lazy, parseJson, settled } from "aula-engine";
import type { SiteList } from "aula-engine";
import { Parsers } from "aula-engine/parsers";
import { FileError } from "aula-ui/crash";

import type { FilesLike } from "./capabilities.ts";

/** The bundle of a video in the list: the folder and the manifest of its files. */
type ListedBundle = Pick<SiteList["playlists"][number]["videos"][number], "bundle" | "manifest">;

const encode = (path: string): string => path.split("/").map(encodeURIComponent).join("/");

/** `bytes`, the list at `url`, decoded as the `SiteList` of this build
 * (`Parsers.SiteList` of aula-engine). Any other shape is a `FileError` with the
 * failures of the parser. */
function decode(url: string, bytes: Uint8Array): SiteList {
  const json = parseJson(new TextDecoder().decode(bytes));
  if (json._tag === "Left") throw new FileError(url, json.left);
  const decoded = Parsers.SiteList.safeParse(json.right);
  if (!decoded.success) {
    throw new FileError(url, new Error(`the site list does not match this page (${printErrors(decoded.errors)})`));
  }
  return decoded.data;
}

/** `site` with the one video `only`: its root is the video. */
function siteOf(site: SiteList, only: string): SiteList {
  for (const playlist of site.playlists) {
    const video = playlist.videos.find(({ id }) => id === only);
    if (video == null) continue;
    return {
      ...site,
      root: "video",
      title: video.title,
      description: video.description,
      playlists: [{ ...playlist, videos: [video] }],
    };
  }
  throw new Error(`the site has no video ${only}`);
}

/** The files of the site at `siteRoot`. `download` gets the bytes at a URL from the site root (an
 * HTTP error throws); `list` is the URL of the site list from the site root (`PageData.list`);
 * `saved` gives the voices and the saved files of each video;
 * `only` is the one video of the page (null: each video of the list). A hosted file's URL in the list is from the site root, or absolute. Each file is downloaded at most
 * one time; `await using` closes the downloads. */
export function siteFiles(
  download: (url: string) => Promise<Uint8Array>,
  list: string,
  siteRoot: URL,
  saved: FilesLike["saved"],
  only: string | null | undefined,
): FilesLike & AsyncDisposable {
  const lazies = Lazy.scope();
  const getSite = lazies.async(async () => {
    const site = decode(new URL(list, siteRoot).href, await download(list));
    const json = only == null ? site : siteOf(site, only);
    const hosted = new Map(json.hosted.map((file) => [file.sha256, new URL(file.url, siteRoot).href]));
    const bundles = new Map<string, ListedBundle>(
      json.playlists.flatMap((playlist) => playlist.videos.map((video) => [video.id, video] as const)),
    );
    return { json, bundles, hosted };
  });
  const getFile = lazies.keyed((url: string) => download(url));
  const bundleOf = async (video: string): Promise<ListedBundle> => {
    const listed = (await getSite()).bundles.get(video);
    if (listed == null) throw new Error(`the site has no video ${video}`);
    return listed;
  };
  const read = async (video: string, path: string): Promise<Uint8Array> => {
    const { bundle } = await bundleOf(video);
    return getFile(`${bundle}${encode(path)}`);
  };
  const readMedia = async (video: string, path: string): Promise<Uint8Array> => {
    const { manifest } = await bundleOf(video);
    const json = parseJson(new TextDecoder().decode(await read(video, manifest)));
    if (json._tag === "Left") throw json.left;
    const parsed = Parsers.BundleManifest.safeParse(json.right);
    if (!parsed.success) throw new Error(`the manifest of the video ${video}: ${printErrors(parsed.errors)}`);
    const file = parsed.data.media[path];
    if (file == null) throw new Error(`the bundle of the video ${video} has no file ${path}`);
    return read(video, file);
  };
  return {
    manifestUrl: async (video) => {
      const { bundle, manifest } = await bundleOf(video);
      return new URL(`${bundle}${encode(manifest)}`, siteRoot).href;
    },
    media: (video, path) => settled(readMedia(video, path)),
    listing: async () => {
      const { root, title, description, playlists } = (await getSite()).json;
      return { root, title, description, playlists };
    },
    catalog: async () => (await getSite()).json.catalog,
    saved,
    hosted: async () => (await getSite()).hosted,
    [Symbol.asyncDispose]: () => lazies[Symbol.asyncDispose](),
  };
}
