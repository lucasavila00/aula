# ADR 04: `aula web` and `aula site` are the same app

## Decision

`aula web` and `aula site` are equal by construction. One function, `siteFiles` (`packages/aula-cli/src/site.ts`), makes the files of a site: a map from each path to its media type and its bytes. The engine makes the list (`site-files` of `crates/aula-site`): every path, its media type, the HTML of each page and the hosted files that the site has; `siteFiles` reads the bytes. `aula site` writes the map to its folder. `aula web` serves the map from memory and makes it again after each change. There is one page package, one Vite build, one writer and one reader of the site list (`site-<build id>.json`, whose name `index.html` gives the page, so a browser cannot pair a new entry script with an old list (#1314)). A path that is not in the map is 404 in both.

Each video of a site is a bundle folder, `<video>/`, next to the player in `assets/<build>/`:

| Path | What it has |
| --- | --- |
| `site-<build>.json` | The site list: the root, the series and the bundle folder of each video. |
| `<video>/aula-bundle.json` | The manifest: `format`, the `aula` version, the data of the video (`id`, `title`, `description`, `language`, `narrator`, `music`, `views`, `chapters`), its `entry` file and each file of the bundle with its SHA-256 and its size. |
| `<video>/code/` | The code of the video only: the entry chunk, its static imports, the lazy parts of the video (its chapters and its thumbnail) and their source maps. |
| `<video>/media/` | Only the files that this code imports. |

A bundle and a site hold no text of a video. The article view makes the Markdown of a video in the browser, after it runs the code of the video (`video-markdown` of the engine), and `llms.txt` links the article page of each video. Reason: a host that runs no video code can serve a bundle.

The engine makes each file of a bundle (`site-files`, `bundle-manifest`, `link-bundle` of `crates/aula-site`). The code names no path of the site. It imports each package that the player provides (`@beff/aula`, `@beff/aula-method`) from a module of its own bundle, `code/aula-provide-<package>.js`. That module reads the package from `globalThis[Symbol.for("aula-provide:<package>")]`, where the build worker puts the player's module (from `assets/<build>/provided.json`) before it imports a bundle. Reason: a module worker reads no import map in Chromium, Firefox or WebKit, so the worker cannot map a bare name. Thus a bundle has the same bytes at every URL. The site list gives the URL of each bundle folder, from the site root, at any depth or origin. The build worker reads its manifest with the engine (`read-bundle`), which refuses another `format` or another `aula` version. Then the worker imports `entry` and reads each media file from the folder. Reason: one video can move, or be served from another host, without the rest of its site.

The page is one app (#1281). `siteFiles` writes the same app page at the path of each route: the root (`index.html`), the page of each series of a library (`<series>/index.html`), the player of each video (`<video>/index.html`) and the article of each video that has one (`<video>/article/index.html`). It writes no picture: the page draws the thumbnails of the videos ([ADR 09](09-site-bundles-projects.md)). Each page differs only in its title, its Open Graph tags and its `<base href>`. The built page is a template with no text of a language: its language, its title, its data and each string of the splash are slots (`{{aula:<name>}}`), which `site-files` fills in the language of the root; a slot with no string is an error. The router of the app (TanStack Router, routes in code) reads the URL. A move between the videos and the views changes the URL in the history and does not load the page, so the engine and the narrator start one time. Reason: a link opened cold works on any static host with no rewrite rule, and an unknown path gets the 404 of the host. `VIEWS` of `aula-site` is the one list of the views, as plain data (name, path, theme flag): the routes of the app and the pages that `siteFiles` writes come from it. The engine makes every path of a site (`site-paths` of `crates/aula-site`): the page of each view, the bundle folder of each video, the name of the site list and the URL of each hosted file (`<sha256>/<file>` of its host). The engine writes them into the site list and the page's data element, and the page reads them there. Reason: no layer keeps its own list of paths, so they cannot differ.

A difference between them needs a reason. These are the only differences:

- **Live rebuild and reload.** `aula web` makes the files again after a change and tells the page with server-sent events (`/changes`). Its site list can carry the diagnostics of the code, which the page shows; `aula site` stops with an error. It sends `Cache-Control: no-cache`. Reason: an author edits the files.
- **Offline assets.** The pages of `aula web` load the voice and music files from `/aula-assets/`, and the server serves them from the CLI's asset cache. Reason: the author can work with no network.
- **Cross-origin isolation.** `aula web` sends the COOP, COEP and CORP headers (`isolation-headers` of the engine). A static host cannot, so the page registers the service worker `isolation.js`, which the build gives the same headers. The same code (`packages/aula-player/src/isolation/register.ts`) decides in the browser. Reason: a static host cannot set headers.
- **Options of `aula site`.** `--base` and `--copy-assets`. Reason: they set how and where a site is published. The title and the voice of a site come from its entry module (`AulaLibrary`, `AulaSeries` or `AulaVideo`), so `aula web` and `aula site` show the same.

## Why

A difference with no reason costs time: a bug shows in one and not in the other, and a test of one does not cover the other. One function for the files removes the copies; a test (`packages/aula-cli/test/web/web.test.ts`) checks that `aula web` serves the same bytes as `aula site` writes.
