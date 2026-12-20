// The data of the page (`PageData` of aula-project): `aula site` and `aula web` write it in the
// page's HTML, in the element `PAGE_DATA_ID` of aula-engine. It names the site list, the weight
// file of aula-voice in the language of the repository, the language and the voices of the site. The
// page builds no path: it reads them here and in the site list (`SiteList.paths`).
//
// The JSON of that element comes from the CLI, so it is data this build did not write: it is
// parsed with `Parsers.PageData` of aula-project, and a failure is one error of its failures.

import { Parsers, type PageData } from "aula-project";
import { PAGE_DATA_ID, parseJson } from "aula-engine";
import { printErrors } from "@beff/client";
import type { Capabilities } from "@beff/diy";
import type { NarrationLanguage } from "@beff/aula";

import type { DocumentCapability, PageCapability, Site } from "./capabilities.ts";
import { ISOLATION_FAIL_MARK } from "./isolation/register.ts";

/** The data of the page `document`, with the URL of `weights` absolute: a relative URL is resolved
 * against the page's base, so a worker can use it too. Call it when the page opens: its base is
 * the site root then (`siteRoot` in route.ts), and a later move to a video's URL changes it. */
export function pageData(document: {
  readonly baseURI: string;
  getElementById(id: string): { readonly textContent: string | null | undefined } | null | undefined;
}): PageData {
  const text = document.getElementById(PAGE_DATA_ID)?.textContent;
  if (!text) throw new Error(`the page has no element #${PAGE_DATA_ID}`);
  const json = parseJson(text);
  if (json._tag === "Left") throw json.left;
  const parsed = Parsers.PageData.safeParse(json.right);
  if (!parsed.success) {
    throw new Error(`the page's data (#${PAGE_DATA_ID}): ${printErrors(parsed.errors)}`);
  }
  const data = parsed.data;
  return { ...data, weights: { ...data.weights, url: new URL(data.weights.url, document.baseURI).href } };
}

/** The voices that the host of the page adds to the voices of the site: the content of each
 * `<meta name="aula-voice" content="<voice>">`. aula-cloud adds `cloud/voice` to the pages whose
 * build made its cues; `aula site` and `aula web` add none. */
export function hostVoices(document: {
  querySelectorAll(selector: string): Iterable<{ getAttribute(name: string): string | null | undefined }>;
}): string[] {
  return [...document.querySelectorAll('meta[name="aula-voice"]')]
    .map((meta) => meta.getAttribute("content")?.trim() ?? "")
    .filter((voice) => voice !== "");
}

/** The voice that the host of the page recommends for every video: the content of
 * `<meta name="aula-recommended-voice" content="<voice>">`, or null when the page has none. aula-cloud
 * recommends `cloud/voice` on the pages whose build made its cues; `aula site` and `aula web`
 * recommend none, so each video speaks with its own recommended voice. */
export function hostRecommended(document: {
  querySelectorAll(selector: string): Iterable<{ getAttribute(name: string): string | null | undefined }>;
}): string | null | undefined {
  const [meta] = document.querySelectorAll('meta[name="aula-recommended-voice"]');
  const voice = meta?.getAttribute("content")?.trim() ?? "";
  return voice === "" ? null : voice;
}

/** The language of the repository, from the page's data. */
export const pageLanguage = (capabilities: Capabilities<DocumentCapability>): NarrationLanguage =>
  pageData(capabilities.document).language;

/** What the page's data and the browser say of the site, read one time when the page opens. The
 * early isolation script marked the root element when the page will not be isolated and will not
 * load again (#1315): the app shows the error screen before it lists or plays a video. A page whose
 * isolation load is still to come has no mark yet: it loads again, isolated, and never gets here
 * not isolated. */
export function readSite(capabilities: Capabilities<DocumentCapability | PageCapability>): Site {
  const data = pageData(capabilities.document);
  return {
    language: data.language,
    voices: [...data.voices, ...hostVoices(capabilities.document)],
    recommended: hostRecommended(capabilities.document),
    weights: data.weights,
    isolationFailed:
      !capabilities.page.isolated && capabilities.document.documentElement.hasAttribute(ISOLATION_FAIL_MARK),
    browser: capabilities.page.userAgent,
  };
}
