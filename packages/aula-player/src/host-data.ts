// The host data of a page (`aula-host.json`, contract 2: the player API of docs/contracts/build-play.md): what the host of a site of `aula build` gives its built player. The page data
// names it (`PageData.host`); the player reads it one time when the page opens, checks `contract`
// first and parses it with the reader of aula-engine/contract. It gives the base URL of the CDN
// files, the folder of the speech and the host picks for each video.
//
// The lite start data (the `aula-lite` element of the card) is read here too: the lite player
// learns its site, its video and its page from it.

import { type HostData, type LiteStart, readHostData, readLiteStart } from "aula-engine/contract";
import { parseJson } from "aula-engine";

/** The host data of a page, with each URL absolute. */
export interface PageHost {
  /** The base URL of the CDN files: the URL of a file is this and then its key. */
  readonly cdn: string;
  readonly narration: HostData["narration"];
  /** The origin of the page that shows the player in a frame and gets its messages. */
  readonly app: string;
}

/** The host data at `host` from `siteRoot` (`PageData.host`), with `download` the text at a URL.
 * A host of another contract, or data that is not of the type,
 * rejects with its one line. */
export async function pageHost(
  download: (url: URL) => Promise<string>,
  host: string,
  siteRoot: URL,
): Promise<PageHost> {
  const url = new URL(host, siteRoot);
  const json = parseJson(await download(url));
  const read = readHostData(json._tag === "Left" ? null : json.right);
  if ("refused" in read) throw new Error(read.refused);
  const { app, cdn, narration } = read.value;
  // A URL of the host data is absolute, or relative to the URL of the host data.
  return {
    app,
    cdn: new URL(cdn, url).href,
    narration: { ...narration, speechFolder: new URL(narration.speechFolder, url).href },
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

/** The voices of a video on a page of a host. */
export interface Offered {
  /** The initial narrator of the video on this host. */
  readonly initial: string;
  /** The voices whose speech the host prepared: the player downloads it. */
  readonly prepared: readonly string[];
  /** The one voice of `prepared`; or, when `prepared` has two or more, these and then the live
   * voices of the page, each id one time. */
  readonly voices: readonly string[];
}

/** The voices of `video` on `host`, on a page with the live voices `live`. */
export function offeredNarrators(host: PageHost, video: string, live: readonly string[]): Offered {
  const pick = Object.hasOwn(host.narration.videos, video) ? host.narration.videos[video] : null;
  if (pick == null || !pick.preNarrators.includes(pick.narrator))
    throw new Error(`the host has no initial pre-narrator of ${video}`);
  const prepared = Array.from(new Set(pick.preNarrators));
  const voices = prepared.length === 1 ? prepared : Array.from(new Set([...prepared, ...live]));
  return { initial: pick.narrator, prepared, voices };
}
