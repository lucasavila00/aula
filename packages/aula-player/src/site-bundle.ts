// The files of the page: the site list at the site root and the bundle of each video
// (`<video>/`), as `aula build` writes them (ADR 04). The page's data names the site list
// (`PageData.list`, src/page-data.ts): its name has the hash of its content, so a page never reads a
// list of another build (#1314). The list is a `SiteList` of aula-engine: what the site lists (its
// title, its series and their videos, so the list shows before the engine loads), every path of the
// site (the manifest of the bundle of each video among them) and the catalog.
//
// A video plays from its bundle: the build worker reads its manifest (`aula-bundle-<hash>.json`,
// which the list names) with the engine, imports its entry file (`code/…`, ADR 16) and reads the
// files that its scenes import (`media/`): the manifest gives the file of each path of the
// repository. The page only downloads the files of the folder. So a bundle plays from any folder
// that the list names. The article of a video reads the loaded video, as the player does (#1283): it
// waits for the engine with the player. The list has every path of the site (`paths`): the page
// finds a hosted file there, by its SHA-256. A page with host data (`aula-host.json` of a site of
// `aula build`, src/host-data.ts) loads it from the `cdn` of the host data and its key; another page
// from its URL in the list.
//
// The list comes from a host, so it is not data this build wrote: it is validated here, at the
// load boundary. A list that does not decode, or whose shape is not the shape this build reads
// (an old list from a cache, #1314), is a file of the site that did not load (`FileError`).

import { printErrors } from "@beff/client";
import { Lazy, parseJson, settled } from "aula-engine";
import type { PinnedFile, SiteList } from "aula-engine";
import type { ListedBundle } from "aula-project";
import { Parsers as SiteParsers } from "aula-engine/parsers";
import { FileError } from "aula-ui/crash";

import type { FilesLike } from "./capabilities.ts";
import type { PageHost } from "./host-data.ts";
import { Parsers } from "./parsers.ts";

const encode = (path: string): string => path.split("/").map(encodeURIComponent).join("/");

/** `bytes`, the list at `url`, decoded as the `SiteList` of this build
 * (`Parsers.SiteList` of src/parsers.ts). Any other shape is a `FileError` with the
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
  for (const series of site.series) {
    const video = series.videos.find(({ id }) => id === only);
    if (video == null) continue;
    return {
      ...site,
      root: "video",
      title: video.title,
      description: video.description,
      series: [{ ...series, videos: [video] }],
      paths: { ...site.paths, videos: site.paths.videos.filter(({ id }) => id === only) },
    };
  }
  throw new Error(`the site has no video ${only}`);
}

/** The files of the site at `siteRoot`. `download` gets the bytes at a URL from the site root (an
 * HTTP error throws); `list` is the URL of the site list from the site root (`PageData.list`);
 * `aula` is the version of aula of this page; `host` is the host data of the page (null: none);
 * `only` is the one video of the page (null: each video of the list). A hosted file's URL in the list is from the site root, or absolute. Each file is downloaded at most
 * one time; `await using` closes the downloads. */
export function siteFiles(
  download: (url: string) => Promise<Uint8Array>,
  list: string,
  aula: string,
  siteRoot: URL,
  host: Promise<PageHost | null | undefined>,
  only: string | null | undefined,
): FilesLike & AsyncDisposable {
  const lazies = Lazy.scope();
  const getSite = lazies.async(async () => {
    const site = decode(new URL(list, siteRoot).href, await download(list));
    const json = only == null ? site : siteOf(site, only);
    const data = await host;
    const hosted = new Map(
      json.paths.hosted.map((file) => [
        file.sha256,
        data == null ? new URL(file.url, siteRoot).href : new URL(file.key, data.cdn).href,
      ]),
    );
    const bundles = new Map<string, ListedBundle>(json.paths.videos.map((video) => [video.id, video]));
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
    const parsed = SiteParsers.BundleManifest.safeParse(json.right);
    if (!parsed.success) throw new Error(`the manifest of the video ${video}: ${printErrors(parsed.errors)}`);
    const file = parsed.data.media[path];
    if (file == null) throw new Error(`the bundle of the video ${video} has no file ${path}`);
    return read(video, file);
  };
  return {
    root: siteRoot.href,
    videos: async () => {
      const { bundles } = await getSite();
      return { aula, videos: [...bundles.values()].map(({ id, bundle, manifest }) => ({ id, bundle, manifest })) };
    },
    manifestUrl: async (video) => {
      const { bundle, manifest } = await bundleOf(video);
      return new URL(`${bundle}${encode(manifest)}`, siteRoot).href;
    },
    file: (video, path) => settled(read(video, path)),
    media: (video, path) => settled(readMedia(video, path)),
    listing: async () => {
      const { root, title, description, series } = (await getSite()).json;
      return { root, title, description, series };
    },
    catalog: async () => (await getSite()).json.catalog,
    host: () => host,
    hostedUrl: async (file: Pick<PinnedFile, "name" | "sha256">) => {
      const url = (await getSite()).hosted.get(file.sha256);
      if (url == null) throw new Error(`the site has no hosted file ${file.name} (${file.sha256})`);
      return url;
    },
    [Symbol.asyncDispose]: () => lazies[Symbol.asyncDispose](),
  };
}
