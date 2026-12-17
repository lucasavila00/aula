// The data of the page (`PageData` of aula-project): `aula site` and `aula web` write it in the
// page's HTML, in the element `PAGE_DATA_ID` of aula-site. It names the site bundle, the weight
// file of aula-voice in the language of the root, the language and the voices of the site. The
// page builds no path: it reads them here and in the site bundle (`SiteBundle.paths`).
//
// The JSON of that element comes from the CLI, so it is data this build did not write: it is
// parsed with `Parsers.PageData` of aula-project, and a failure is one error of its failures.

import { Parsers, type PageData } from "aula-project";
import { printErrors } from "@beff/client";
import { PAGE_DATA_ID } from "aula-site";

/** The data of the page `document`, with `weights` as an absolute URL: a relative URL is resolved
 * against the page's base, so a worker can use it too. Call it when the page opens: its base is
 * the site root then (`siteRoot` in route.ts), and a later move to a video's URL changes it. */
export function pageData(document: {
  readonly baseURI: string;
  getElementById(id: string): { readonly textContent: string | null | undefined } | null | undefined;
}): PageData {
  const text = document.getElementById(PAGE_DATA_ID)?.textContent;
  if (!text) throw new Error(`the page has no element #${PAGE_DATA_ID}`);
  const parsed = Parsers.PageData.safeParse(JSON.parse(text));
  if (!parsed.success) {
    throw new Error(`the page's data (#${PAGE_DATA_ID}): ${printErrors(parsed.errors)}`);
  }
  const { voices, ...data } = parsed.data;
  return {
    ...data,
    weights: new URL(data.weights, document.baseURI).href,
    ...(voices == null ? {} : { voices }),
  };
}
