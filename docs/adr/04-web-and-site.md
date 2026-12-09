# ADR 04: `aula web` and `aula site` are the same app

## Decision

`aula web` and `aula site` are equal by construction. One function, `siteFiles` (`packages/aula-cli-src/src/site.ts`), makes the files of a site: a map from each path to its bytes. `aula site` writes the map to its folder. `aula web` serves the map from memory and makes it again after each change. There is one page package, one Vite build, one `bundle.json` writer and one reader. A path that is not in the map is 404 in both.

A difference between them needs a reason. These are the only differences:

- **Live rebuild and reload.** `aula web` makes the files again after a change and tells the page with server-sent events (`/changes`). Its `bundle.json` can carry the diagnostics of the code, which the page shows; `aula site` stops with an error. It sends `Cache-Control: no-cache`. Reason: an author edits the files.
- **Offline assets.** The pages of `aula web` load the voice and music files from `/aula-assets/`, and the server serves them from the CLI's asset cache. Reason: the author can work with no network.
- **Cross-origin isolation.** `aula web` sends the COOP, COEP and CORP headers. A static host cannot, so the page registers the service worker `isolation.js`. The same code (`packages/aula-app/src/isolation/register.ts`) decides in the browser. Reason: a static host cannot set headers.
- **Options of `aula site`.** `--base` and `--copy-assets`. Reason: they set how and where a site is published. The title and the voice of a site come from its `index.ts` (`defineSeries`), so `aula web` and `aula site` show the same.

## Why

A difference with no reason costs time: a bug shows in one and not in the other, and a test of one does not cover the other. One function for the files removes the copies; a test (`packages/aula-cli-src/src/web/web.test.ts`) checks that `aula web` serves the same bytes as `aula site` writes.
