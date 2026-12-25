// The data of the page (`PageData` of crates/aula-site): `aula build` writes it in the
// page's HTML, in the element `PAGE_DATA_ID` of aula-engine. On a host that writes the page it is a file of the site, and
// the entry of the page puts it in that element (`putPageData`). It names the site list, the
// language of the repository and, when the browser speaks, the weight file of aula-voice and the voices of the site. The
// page builds no path: it reads them here and in the site list (`SiteList`).
//
// The JSON of that element comes from the CLI, so it is data this build did not write: it is
// parsed with `Parsers.PageData` of aula-engine, and a failure is one error of its failures.

import type { PrebuiltSite } from "aula-engine/contract";
import { Parsers } from "aula-engine/parsers";
import type { PageData, PageHost } from "aula-engine/site";
import { fault, PAGE_DATA_ID, parseJson } from "aula-engine";
import { printErrors } from "@beff/client";
import type { Capabilities } from "@beff/diy";
import type { NarrationLanguage } from "@beff/aula";

import type { DocumentCapability, PageCapability, Site } from "./capabilities.ts";
import { ISOLATION_FAIL_MARK } from "./isolation/register.ts";

/** The data of the page `document`, with the URL of the weight file absolute: a relative URL is resolved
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
  const { live, ...data } = parsed.data;
  if (live == null) return data;
  const { weights } = live;
  return { ...data, live: { ...live, weights: { ...weights, url: new URL(weights.url, document.baseURI).href } } };
}

/** Puts the data `text` of the page of a video in the page `document`, and its language on the root element. A host gives
 * the text: a file of the site, which the start data names. The page of a host plays only files: other data is an error. */
export function putPageData(
  document: Pick<Document, "baseURI" | "documentElement" | "getElementById">,
  text: string,
): PageData & { readonly host: Extract<PageHost, { kind: "cloud" }> } {
  const element =
    document.getElementById(PAGE_DATA_ID) ?? fault(`the page has no element #${PAGE_DATA_ID}`, "report it");
  element.textContent = text;
  const { live, host, ...data } = pageData(document);
  if (live != null || host.kind !== "cloud")
    return fault("the data of the page is not of a page of a host", "build the video again");
  document.documentElement.lang = data.language;
  return { ...data, host };
}

/** The language of the repository, from the page's data. */
export const pageLanguage = (capabilities: Capabilities<DocumentCapability>): NarrationLanguage =>
  pageData(capabilities.document).language;

/** What the page's data and the browser say of the site, read one time when the page opens. The
 * early isolation script marked the root element when the page will not be isolated and will not
 * load again (#1315): the app shows the error screen before it lists or plays a video. A page whose
 * isolation load is still to come has no mark yet: it loads again, isolated, and never gets here
 * not isolated. `prebuilt` is the data of a prebuilt page (`FilesLike.prebuilt`). */
export function readSite(
  capabilities: Capabilities<DocumentCapability | PageCapability>,
  prebuilt: PrebuiltSite | null | undefined,
): Site {
  const data = pageData(capabilities.document);
  return {
    language: data.language,
    isolationFailed:
      !capabilities.page.isolated && capabilities.document.documentElement.hasAttribute(ISOLATION_FAIL_MARK),
    narration:
      prebuilt == null
        ? {
            mode: "dynamic",
            ...(data.live ?? fault("the page has no voice and no final sounds", "build the site again")),
          }
        : { mode: "prebuilt", prebuilt },
    browser: capabilities.page.userAgent,
  };
}
