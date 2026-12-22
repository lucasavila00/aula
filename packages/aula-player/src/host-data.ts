// The host data of a page (`aula-host.json`, contract 1: the player API of docs/contracts/build-play.md): what the host of a site of `aula build` gives its built player. The page data
// names it (`PageData.host`); the player reads it one time when the page opens, checks `contract`
// first and parses it with the Beff type of aula-cloud-core. It gives the base URL of the CDN
// files, the cue folder and the host picks for each video.
//
// The lite start data (the `aula-lite` element of the card) is read here too: the lite player
// learns its site, its video and its page from it.

import { type HostData, type LiteStart, readHostData, readLiteStart } from "aula-cloud-core";
import { parseJson } from "aula-engine";

/** The host data of a page, with each URL absolute. */
export interface PageHost {
  /** The base URL of the CDN files: the URL of a file is this and then its key. */
  readonly cdn: string;
  readonly narration: HostData["narration"];
  /** The origin of the page that shows the player in a frame and gets its messages. */
  readonly app: HostData["app"];
}

/** The host data at `host` from `siteRoot` (`PageData.host`), with `download` the text at a URL,
 * or null when the page names none. A host of another contract, or data that is not of the type,
 * rejects with its one line. */
export async function pageHost(
  download: (url: URL) => Promise<string>,
  host: string | null | undefined,
  siteRoot: URL,
): Promise<PageHost | null | undefined> {
  if (host == null) return null;
  const url = new URL(host, siteRoot);
  const json = parseJson(await download(url));
  const read = readHostData(json._tag === "Left" ? null : json.right);
  if ("refused" in read) throw new Error(read.refused);
  const { app, cdn, narration } = read.value;
  // A URL of the host data is absolute, or relative to the URL of the host data.
  return {
    app,
    cdn: new URL(cdn, url).href,
    narration: { ...narration, cueFolder: new URL(narration.cueFolder, url).href },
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

/** The host names the initial voice and the pre-narrators of this video. */
export function offeredNarrators(host: PageHost, video: string, live: readonly string[]) {
  const pick = Object.hasOwn(host.narration.videos, video) ? host.narration.videos[video] : null;
  if (pick == null || !pick.preNarrators.includes(pick.narrator))
    throw new Error(`the host has no initial pre-narrator of ${video}`);
  const byId = new Map(host.narration.narrators.map((entry) => [entry.id, entry]));
  const pre = Array.from(new Set(pick.preNarrators)).map((id) => {
    const row = byId.get(id);
    if (row == null) throw new Error(`the host has no narrator ${id}`);
    return row;
  });
  return { initial: pick.narrator, pre, voices: Array.from(new Set([...pick.preNarrators, ...live])) };
}
