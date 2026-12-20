// The host data of a page (`aula-host.json`, contract 1: the player API of reference/build.md of
// @beff/aula-method): what the host of a site of `aula build` gives its built player. The page data
// names it (`PageData.host`); the player reads it one time when the page opens, checks `contract`
// first and parses it with the Beff type of aula-cloud-core. It gives the base URL of the hosted
// files and the cloud voice of the site: its narrator, the voice and the build of its cues, and the
// folder of its cues. A page of `aula site` or `aula web` has no host data.
//
// The lite start data (the `aula-lite` element of the card) is read here too: the lite player
// learns its site, its video and its page from it.

import { type LiteStart, readHostData, readLiteStart } from "aula-cloud-core";
import { parseJson } from "aula-engine";

/** The host data of a page, with each URL absolute. */
export interface PageHost {
  /** The base URL of the hosted files: the URL of a file is this and then its key. */
  readonly hosted: string;
  readonly narration: {
    /** The voice id of the cues: the player uses the cues only for this voice. */
    readonly narrator: string;
    readonly cueVoice: string;
    readonly cueBuild: string;
    /** The base URL of the finished cues: the URL of a cue is this and then its hash. */
    readonly cueFolder: string;
  };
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
  const { hosted, narration } = read.value;
  // A URL of the host data is absolute, or relative to the URL of the host data.
  return {
    hosted: new URL(hosted, url).href,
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
