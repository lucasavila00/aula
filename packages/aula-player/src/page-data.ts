// The data of the page (`PageData` of crates/aula-site): `aula build` writes it in the
// page's HTML, in the element `PAGE_DATA_ID` of aula-engine. It names the site list, the weight
// file of aula-voice in the language of the repository, the language and the voices of the site. The
// page builds no path: it reads them here and in the site list (`SiteList`).
//
// The JSON of that element comes from the CLI, so it is data this build did not write: it is
// parsed with `Parsers.PageData` of aula-engine, and a failure is one error of its failures.

import type { HostNarration } from "aula-engine/contract";
import { Parsers } from "aula-engine/parsers";
import type { PageData } from "aula-engine/site";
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

/** The data of the page with the HTML `html` of the site at `root`. The HTML is read as the content
 * of a `<template>`, not with DOMParser: a document of DOMParser keeps the CSP of this page
 * (`base-uri 'self'` in the card of Claude), which the `<base href>` of the HTML can violate. The
 * content of a template sets no base URL. `page` is the document of this page. */
export function pageDataOf(page: Pick<Document, "createElement">, html: string, root: URL): PageData {
  const template = page.createElement("template");
  template.innerHTML = html;
  return pageData({ baseURI: root.href, getElementById: (id) => template.content.getElementById(id) });
}

/** The language of the repository, from the page's data. */
export const pageLanguage = (capabilities: Capabilities<DocumentCapability>): NarrationLanguage =>
  pageData(capabilities.document).language;

/** What the page's data and the browser say of the site, read one time when the page opens. The
 * early isolation script marked the root element when the page will not be isolated and will not
 * load again (#1315): the app shows the error screen before it lists or plays a video. A page whose
 * isolation load is still to come has no mark yet: it loads again, isolated, and never gets here
 * not isolated. `narration` is the speech that the page has (`FilesLike.narration`). */
export function readSite(
  capabilities: Capabilities<DocumentCapability | PageCapability>,
  narration: HostNarration | null | undefined,
): Site {
  const data = pageData(capabilities.document);
  return {
    language: data.language,
    voices: data.voices,
    weights: data.weights,
    isolationFailed:
      !capabilities.page.isolated && capabilities.document.documentElement.hasAttribute(ISOLATION_FAIL_MARK),
    narration: narration == null ? { mode: "onlyLive" } : { mode: "withPrebuilt", narration },
    browser: capabilities.page.userAgent,
  };
}
