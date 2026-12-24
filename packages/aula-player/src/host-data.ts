// The host data of a page (`aula-host.json`, the player API of docs/contracts/build-play.md): what the host of a site of `aula build` gives its built player. The page data
// names it (`PageData.host`); the player reads it one time when the page opens, and
// parses it with the reader of aula-engine/contract. It gives the base URL of the CDN
// files, the folder of the final sounds and the host picks for each video.
//
// The lite start data (the `aula-lite` element of the card) is read here too: the lite player
// learns its site, its video and its page from it.

import { type PrebuiltSite, type LiteStart, readHostData, readLiteStart } from "aula-engine/contract";
import type { PageHost as PageDataHost } from "aula-engine/site";
import { parseJson } from "aula-engine";

/** The host data of a page, with each URL absolute. */
export interface PageHost {
  /** The base URL of the CDN files: the URL of a file is this and then its key. */
  readonly cdn: string;
  readonly prebuilt: PrebuiltSite;
  /** The origin of the page that shows the player in a frame and gets its messages. */
  readonly app: string;
  /** Whether that page takes a comment on the video. */
  readonly comment: boolean;
}

/** `prebuilt` with the URL of its folder absolute: it is absolute, or relative to `base`. */
const absolute = (prebuilt: PrebuiltSite, base: URL): PrebuiltSite => ({
  ...prebuilt,
  mixFolder: new URL(prebuilt.mixFolder, base).href,
});

/** The data that makes the page at `siteRoot` prebuilt: of its host data `host`, or of the data of a page of a static host
 * (`aula build --prebuilt`), `data`. Null: the browser speaks. */
export async function prebuiltSite(
  data: PageDataHost,
  host: Promise<PageHost> | null | undefined,
  siteRoot: URL,
): Promise<PrebuiltSite | null | undefined> {
  if (host != null) return (await host).prebuilt;
  return data.kind === "static" && data.prebuilt != null ? absolute(data.prebuilt, siteRoot) : null;
}

/** The host data at `host` from `siteRoot` (`PageData.host`), with `download` the text at a URL.
 * Data that is not of the type rejects with its one line. */
export async function pageHost(
  download: (url: URL) => Promise<string>,
  host: string,
  siteRoot: URL,
): Promise<PageHost> {
  const url = new URL(host, siteRoot);
  const json = parseJson(await download(url));
  const read = readHostData(json._tag === "Left" ? null : json.right);
  if ("refused" in read) throw new Error(read.refused);
  const { app, cdn, prebuilt, comment } = read.value;
  // A URL of the host data is absolute, or relative to the URL of the host data.
  return {
    app,
    cdn: new URL(cdn, url).href,
    prebuilt: absolute(prebuilt, url),
    comment,
  };
}

/** The lite start data of the card: the JSON of the element `aula-lite` of `document`. No element,
 * or data that is not of the type, throws its one line. */
export function liteStart(document: {
  getElementById(id: string): { readonly textContent: string | null | undefined } | null | undefined;
}): LiteStart {
  const text = document.getElementById("aula-lite")?.textContent;
  if (text == null) throw new Error(`the lite page has no element #aula-lite: the card gives the lite start data`);
  const json = parseJson(text);
  const read = readLiteStart(json._tag === "Left" ? null : json.right);
  if ("refused" in read) throw new Error(read.refused);
  return read.value;
}

/** The voices of a video on a prebuilt page: the player offers only these, and the browser speaks none. */
export interface Offered {
  /** The initial narrator of the video on this page. */
  readonly initial: string;
  /** The prebuilt voices, each one time: the player downloads their final sounds. */
  readonly prebuilt: readonly string[];
}

/** The voices of `video` in the data `site` of a prebuilt page. */
export function offeredNarrators({ videos }: PrebuiltSite, video: string): Offered {
  const pick = Object.hasOwn(videos, video) ? videos[video] : null;
  if (pick == null || !pick.prebuiltVoices.includes(pick.narrator))
    throw new Error(`the page has no initial prebuilt voice of ${video}`);
  return { initial: pick.narrator, prebuilt: Array.from(new Set(pick.prebuiltVoices)) };
}
