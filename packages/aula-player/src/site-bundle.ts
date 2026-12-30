// The files of the page (`FilesLike`): what the page lists, and the clips of its videos. `aula build` writes the site list of a
// static site at its root (ADR 04), and the data of the page names it (`PageData.list`): its name has the hash of its content, so a
// page never reads a list of another build (#1314). The page of a host lists its one video, from its start.
//
// The site list comes from a host, so it is not data this build wrote: it is validated here, at the
// load boundary. A list that does not decode, or whose shape is not the shape this build reads,
// is a file of the site that did not load (`FileError`).

import { printErrors } from "@beff/client";
import { fault, Lazy } from "aula-engine";
import { parseJson, settled } from "aula-contract/either";
import type { Listing, SiteList } from "aula-engine";
import { Parsers } from "aula-engine/parsers";
import { FileError } from "aula-ui/crash";

import type { FilesLike } from "./capabilities.ts";
import type { PageStart } from "./page-start.ts";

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

/** What the page of a host lists: its one video. The page has no list page, which shows the description of a video, the
 * number of its chapters and its thumbnail. */
const listingOf = ({ videos }: PageStart): Listing => {
  const [video] = Object.values(videos);
  if (video == null) return fault("the start of the page has no video", "report it");
  const { localId, title } = video;
  const listed = { title, description: null };
  return {
    title,
    description: null,
    playlists: [{ id: localId, ...listed, videos: [{ localId, ...listed, chapters: 0, thumbnail: "" }] }],
    pages: false,
  };
};

/** The files of the page with the start `start`. `download` gets the bytes at a URL (an HTTP error throws). `list` is the
 * absolute URL of the site list of a static site: null on the page of a host. Each file is downloaded at most one time;
 * `await using` closes the downloads. */
export function siteFiles(
  download: (url: string) => Promise<Uint8Array>,
  start: PageStart,
  list: string | null | undefined,
): FilesLike & AsyncDisposable {
  const lazies = Lazy.scope();
  const getClip = lazies.keyed((name: string) => download(`${start.files}${name}`));
  const files = {
    start,
    clip: (name: string) => settled(getClip(name)),
    [Symbol.asyncDispose]: () => lazies[Symbol.asyncDispose](),
  };
  if (list == null) return { ...files, listing: () => Promise.resolve(listingOf(start)), music: null };
  const getSite = lazies.async(async () => {
    const site = decode(list, await download(list));
    // The list is at the root of the site. A later move to another page changes the base of the document, so each
    // picture gets its absolute URL here.
    for (const video of site.playlists.flatMap(({ videos }) => videos))
      video.thumbnail = new URL(video.thumbnail, list).href;
    return site;
  });
  return {
    ...files,
    listing: async () => {
      const { title, description, playlists } = await getSite();
      return { title, description, playlists, pages: true };
    },
    music:
      start.live == null
        ? null
        : async () => {
            const { hosted, mix } = await getSite();
            // The list is at the root of the site.
            return { stems: new Map(hosted.map((file) => [file.sha256, new URL(file.url, list).href])), mix };
          },
  };
}
