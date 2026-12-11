# ADR 09: `aula site` bundles the projects; the browser draws the pictures

## Decision

`aula site` is fast: it bundles the projects and writes their pages. It does not render chapters in Node and it does not generate images. `siteFiles` (`packages/aula-cli-src/src/site.ts`) makes text and references: `bundle.json`, `media/`, and the HTML of each page (player, article). A build that writes thousands of PNG files is not acceptable.

Any picture a page shows is drawn in the browser by the web app, with the same engine that plays the live video. The scenes are already in `bundle.json`, because the player needs them. To draw a still, the page renders one frame of a scene to a buffer, keeps buffers in RAM, and puts the image on the page (#1265, and the slides of #1262 later). The server draws nothing either: `aula web` serves the same files as `aula site` (ADR 04).

## Why

Rendering every paragraph of every video at build time makes `aula site` slow in proportion to the size of the series: each chapter rendered on the narrator's clock and each frame encoded to a file, for pictures most readers never open. It also duplicates, in Node, work the browser already does to play the video. Bundling is the fast path: the build reads the projects and writes their text; drawing happens once, on the reader's machine, for the paragraphs the reader actually reaches, with the engine that is already open.

## Consequences

- A page that shows pictures needs JavaScript and the engine; with neither, it shows the text only. That is the article's contract since #1261.
- The site output holds no picture files to clean up, name or keep in sync with the bundle.
- A new kind of picture is a new call to the browser engine (a buffer in RAM), never a new build-time render.
