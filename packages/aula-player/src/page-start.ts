// The start of a page: what the player knows before it loads a file. It has one form for each host. A page of a static site
// has it in its own data (page-data.ts). A host that writes the page of one video, as aula-cloud, has the element
// `aula-start` in it (`Start` of docs/contracts/build-play.md). So the player asks no host for a list of files.

import { type PlayerVideo, type PlayerVoice, readStart, type Start, START_ID } from "aula-contract";
import type { HostedFile, PageData } from "aula-engine/site";
import { fault, type NarrationLanguage, VIEWS } from "aula-engine";

import { siteRoot } from "./route.ts";

/** The start of a page. */
export interface PageStart {
  /** The language of the text of the page (#1459). */
  readonly language: NarrationLanguage;
  /** The absolute URL of the folder of the files of the videos: the name of a file comes after it. */
  readonly files: string;
  /** The absolute URL of the root of a static site. Null: the page of a host, which has one video. */
  readonly root: string | null | undefined;
  /** Each video of the page, by its `localId`. */
  readonly videos: Readonly<Record<string, PlayerVideo>>;
  /** The weight file of the voice of the page. Null: the browser does not speak, and each sound is a file. */
  readonly live: HostedFile | null | undefined;
}

/** The document of the page of a player. */
interface StartDocument {
  getElementById(id: string): { readonly textContent: string | null | undefined } | null | undefined;
}

/** What the host of the page `document` wrote in the element `aula-start`. Null: a page of a static site. */
export function hostStart(document: StartDocument): Start | null | undefined {
  const text = document.getElementById(START_ID)?.textContent;
  if (text == null) return null;
  const start = readStart(text);
  if ("refused" in start) throw new Error(start.refused);
  return start.value;
}

/** The start of the page of a host: its one video. */
export const hostedPage = ({ files, player }: Start): PageStart => ({
  language: player.language,
  files,
  root: null,
  videos: { [player.localId]: player },
  live: null,
});

/** The start of a page of a static site with the data `data`: all videos of the site. Call it when the page opens
 * (`siteRoot` of route.ts). */
export const staticPage = ({ language, files, videos, live }: PageData, document: { baseURI: string }): PageStart => ({
  language,
  files: new URL(files, siteRoot(document)).href,
  root: siteRoot(document).href,
  videos,
  live,
});

/** The root of the router on the page of a host, from the path of the page: the page of the view of `video` is
 * `<root><video>/<path of the view>`. */
export function hostedRoot(pathname: string, video: string): string {
  const page = pathname.replace(/index\.html$/, "");
  // The longest path first: each path ends with that of the player, which is empty.
  for (const { path } of VIEWS.toSorted((a, b) => b.path.length - a.path.length)) {
    const folders = page.endsWith(`/${path}`) ? page.slice(0, page.length - path.length).split("/") : [];
    if (decodeURIComponent(folders.at(-2) ?? "") === video) return `${folders.slice(0, -2).join("/")}/`;
  }
  return fault(`the page ${pathname} is not of the video ${video}`, "report it");
}

/** The video `localId` of the page. */
export const videoOf = ({ videos }: PageStart, localId: string): PlayerVideo =>
  (Object.hasOwn(videos, localId) ? videos[localId] : null) ??
  fault(`the page has no video ${localId}`, "build the site again");

/** The voices of a video on the page: the player offers only these. */
export interface Offered {
  /** The id of the initial narrator of the video on this page. */
  readonly initial: string;
  /** The voices that the video has times of. */
  readonly voices: readonly PlayerVoice[];
}
