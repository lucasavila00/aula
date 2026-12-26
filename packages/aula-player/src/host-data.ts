// The host data of a page (`aula-host.json`, the player API of docs/contracts/build-play.md): what the host of a site of `aula build` gives its built player. The page data
// names it (`PageData.host`); the player reads it one time when the page opens, and
// parses it with the reader of aula-engine/contract. It gives the folder of the saved files and the voices for each video.
//
// The start data that a host puts in the page of a player is read here too: the player learns its site and the file of the
// data of its page from it. The lite player has the element `aula-lite`, and the full player has `aula-full`.

import {
  type FullStart,
  type LiteStart,
  type SavedSite,
  type Read,
  readFullStart,
  readHostData,
  readLiteStart,
} from "aula-engine/contract";
import type { PageHost as PageDataHost } from "aula-engine/site";
import { fault, parseJson } from "aula-engine";

/** The host data of a page, with each URL absolute. */
export interface PageHost {
  readonly saved: SavedSite;
  /** The origin of the page that shows the player in a frame and gets its messages. */
  readonly app: string;
}

/** `saved` with the URL of its folder absolute: it is absolute, or relative to `base`. */
const absolute = (saved: SavedSite, base: URL): SavedSite => ({
  ...saved,
  mixFolder: new URL(saved.mixFolder, base).href,
});

/** The voices and the files of the videos of the page at `siteRoot`: of its host data `host`, or of the data `data` of a page
 * of a static host. */
export async function savedSite(
  data: PageDataHost,
  host: Promise<PageHost> | null | undefined,
  siteRoot: URL,
): Promise<SavedSite> {
  if (host != null) return (await host).saved;
  return data.kind === "static" ? absolute(data.saved, siteRoot) : fault("the page has no host data", "report it");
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
  const { app, saved } = read.value;
  // A URL of the host data is absolute, or relative to the URL of the host data.
  return { app, saved: absolute(saved, url) };
}

/** The document of the page of a player. */
interface StartDocument {
  getElementById(id: string): { readonly textContent: string | null | undefined } | null | undefined;
}

/** The JSON `text` of an element with start data, read by `read`: data that is not of the type throws its one line. */
function startData<T>(text: string, read: (value: unknown) => Read<T>): T {
  const json = parseJson(text);
  const data = read(json._tag === "Left" ? null : json.right);
  if ("refused" in data) throw new Error(data.refused);
  return data.value;
}

/** The lite start data of the card: the element `aula-lite` of `document`. No element is an error. */
export function liteStart(document: StartDocument): LiteStart {
  const text = document.getElementById("aula-lite")?.textContent;
  if (text == null) throw new Error(`the lite page has no element #aula-lite: the card gives the lite start data`);
  return startData(text, readLiteStart);
}

/** The start data of the full player: the element `aula-full` of `document`. Null: a page of a static host. */
export function fullStart(document: StartDocument): FullStart | null | undefined {
  const text = document.getElementById("aula-full")?.textContent;
  return text == null ? null : startData(text, readFullStart);
}

/** The voices of a video on the page: the player offers only these. */
export interface Offered {
  /** The initial narrator of the video on this page. */
  readonly initial: string;
  /** The voices that the video has times of, each one time. */
  readonly voices: readonly string[];
}

/** The voices of `video` in the data `site` of the page. */
export function offeredNarrators({ videos }: SavedSite, video: string): Offered {
  const pick = Object.hasOwn(videos, video) ? videos[video] : null;
  if (pick == null || !pick.voices.includes(pick.narrator))
    throw new Error(`the page has no initial voice of ${video}`);
  return { initial: pick.narrator, voices: Array.from(new Set(pick.voices)) };
}
