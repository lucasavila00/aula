// The Inertia version and the HTML document of the web app. aula-inertia speaks the protocol
// (web.ts makes its server): a first load gets this document with the page in it, and a visit of
// the client gets the page as JSON.
//
// The version of a page is the version of @beff/aula-cloud that the Worker is (cloudVersion). The
// client sends the version of its page in X-Inertia-Version. A visit from a tab of another version
// gets 409 and X-Inertia-Location: the tab then loads the URL again, with the new web app.

import { PAGE_STYLE } from "aula-engine/page-tokens";
import { KUMO_BODY } from "aula-ui/kumo";

/** The scripts and the style of the web app: dist/public/app/ of @beff/aula-cloud, the static
 * assets of an install. */
const APP = "/app";

/** The file names of the script and the style in `APP`, with a hash of their content:
 * scripts/build.ts defines them. */
declare const APP_SCRIPT: string;
declare const APP_STYLE: string;

/** The version of @beff/aula-cloud, from its package.json: scripts/build.ts defines it. */
declare const AULA_CLOUD_VERSION: string;

/** The version of @beff/aula-cloud that this Worker is: the version of its Inertia pages. */
export const cloudVersion = (): string => AULA_CLOUD_VERSION;

/** The `<link rel="icon">` of aula's mark (`aula-engine/mark.svg`): scripts/build.ts defines it. */
declare const AULA_FAVICON: string;

/** The HTML of a first load, with the JSON of its page. */
export function document(pageJson: string): string {
  // `<` in JSON as \u003c: the script element ends at no text of the props.
  const json = pageJson.replace(/</g, "\\u003c");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>aula-cloud</title>
${AULA_FAVICON}
<style id="aula-page-style">${PAGE_STYLE}</style>
<link rel="stylesheet" href="${APP}/${APP_STYLE}">
<script type="module" src="${APP}/${APP_SCRIPT}"></script>
</head>
<body class="bg-kumo-base font-app ${KUMO_BODY}">
<script data-page="app" type="application/json">${json}</script>
<div id="app"></div>
</body>
</html>
`;
}
