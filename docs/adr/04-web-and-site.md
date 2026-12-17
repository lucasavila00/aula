# ADR 04: `aula web` and `aula site` are the same app

## Decision

`aula web` and `aula site` are equal by construction. One function, `siteFiles` (`packages/aula-cli/src/site.ts`), makes the files of a site: a map from each path to its bytes. `aula site` writes the map to its folder. `aula web` serves the map from memory and makes it again after each change. There is one page package, one Vite build, one writer and one reader of the site bundle (`bundle-<build id>.json`, whose name `index.html` gives the page, so a browser cannot pair a new entry script with an old bundle (#1314)). A path that is not in the map is 404 in both.

The page is one app (#1281). `siteFiles` writes the same app page at the path of each route: the root (`index.html`), the page of each series of a library (`<series>/index.html`), the player of each video (`<video>/index.html`) and the article of each video that has one (`<video>/article/index.html`). It writes no picture: the page draws the thumbnails of the videos ([ADR 09](09-site-bundles-projects.md)). Each page differs only in its title, its Open Graph tags and its `<base href>`. The router of the app (TanStack Router, routes in code) reads the URL. A move between the videos and the views changes the URL in the history and does not load the page, so the engine and the narrator start one time. Reason: a link opened cold works on any static host with no rewrite rule, and an unknown path gets the 404 of the host. `VIEWS` of `aula-site` is the one list of the views, as plain data (name, path, theme flag): the routes of the app and the pages that `siteFiles` writes come from it. The engine makes every path of a site (`site-paths` of `crates/aula-site`): the page of each view, the Markdown file, the name of the site bundle and the URL of each hosted file (`<sha256>/<file>` of its host). `siteFiles` writes them into the site bundle and the page's data element, and the page reads them there. Reason: no layer keeps its own list of paths, so they cannot differ.

A difference between them needs a reason. These are the only differences:

- **Live rebuild and reload.** `aula web` makes the files again after a change and tells the page with server-sent events (`/changes`). Its site bundle can carry the diagnostics of the code, which the page shows; `aula site` stops with an error. It sends `Cache-Control: no-cache`. Reason: an author edits the files.
- **Offline assets.** The pages of `aula web` load the voice and music files from `/aula-assets/`, and the server serves them from the CLI's asset cache. Reason: the author can work with no network.
- **Cross-origin isolation.** `aula web` sends the COOP, COEP and CORP headers (`isolation-headers` of the engine). A static host cannot, so the page registers the service worker `isolation.js`, which the build gives the same headers. The same code (`packages/aula-player/src/isolation/register.ts`) decides in the browser. Reason: a static host cannot set headers.
- **Options of `aula site`.** `--base` and `--copy-assets`. Reason: they set how and where a site is published. The title and the voice of a site come from its entry module (`AulaLibrary`, `AulaSeries` or `AulaVideo`), so `aula web` and `aula site` show the same.

## Why

A difference with no reason costs time: a bug shows in one and not in the other, and a test of one does not cover the other. One function for the files removes the copies; a test (`packages/aula-cli/test/web/web.test.ts`) checks that `aula web` serves the same bytes as `aula site` writes.
