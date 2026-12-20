// The Inertia protocol (https://inertiajs.com) of the web app, as the Worker speaks it: a page is
// the name of a React component of aula-cloud-client's pages.tsx and its props. The first request of a browser
// gets the HTML of the app with the page in it; a visit of the client (the header X-Inertia) gets
// the page as JSON. An action answers with a redirect (303) to a page, and a page outside the app
// (the sign-in) with 409 and X-Inertia-Location.

import type { Pages } from "aula-cloud-core";
import { PAGE_STYLE } from "aula-engine/page-tokens";
import { KUMO_BODY } from "aula-ui/kumo";

/** The scripts and the style of the web app: dist/public/app/ of @beff/aula-cloud, the static
 * assets of an install. */
const APP = "/app";

const isVisit = (request: Request): boolean => request.headers.get("X-Inertia") === "true";

/** The answer of a page: its component and props, at the URL of the request. */
export function page<Name extends keyof Pages>(request: Request, component: Name, props: Pages[Name]): Response {
  const url = new URL(request.url);
  const data = {
    component,
    props: { errors: {}, ...props },
    url: url.pathname + url.search,
    version: null,
    flash: {},
    rescuedProps: [],
  };
  if (isVisit(request)) {
    return Response.json(data, { headers: { "X-Inertia": "true", Vary: "X-Inertia" } });
  }
  // `<` in JSON as \u003c: the script element ends at no text of the props.
  const json = JSON.stringify(data).replace(/</g, "\\u003c");
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>aula-cloud</title>
<style id="aula-page-style">${PAGE_STYLE}</style>
<link rel="stylesheet" href="${APP}/app.css">
<script type="module" src="${APP}/app.js"></script>
</head>
<body class="bg-kumo-base ${KUMO_BODY}">
<script data-page="app" type="application/json">${json}</script>
<div id="app"></div>
</body>
</html>
`;
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", Vary: "X-Inertia" } });
}

/** The answer of an action: the browser goes to the page at `path`. */
export const redirect = (path: string): Response => new Response(null, { status: 303, headers: { Location: path } });

/** The named string fields of the JSON body of an action. The body is read once, as
 * `Request.json()` consumes it; a field that is missing or not a string is "". */
export async function actionFields(request: Request, names: readonly string[]): Promise<ReadonlyMap<string, string>> {
  const json: unknown = await request.json();
  return new Map(
    names.map((name) => {
      const value: unknown = Reflect.get(Object(json), name);
      return [name, typeof value === "string" ? value : ""];
    }),
  );
}

/** Sends the browser to a URL outside the pages: a full load, also from a visit of the client. */
export function away(request: Request, path: string): Response {
  if (isVisit(request)) return new Response(null, { status: 409, headers: { "X-Inertia-Location": path } });
  return new Response(null, { status: 302, headers: { Location: path } });
}
