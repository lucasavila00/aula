# ADR 09: `aula site` bundles the projects; the browser draws the pictures

## Decision

`aula site` is fast: it bundles the projects and writes their pages. It does not render chapters in Node and it does not generate images. `siteFiles` (`packages/aula-cli-src/src/site.ts`) makes text and references: `bundle.json`, `media/`, the app page at the path of each route (ADR 04) and the data of each article (`<video>/article.json`). A build that writes thousands of PNG files is not acceptable.

Any picture a page shows is drawn in the browser by the web app, with the same engine that plays the live video. The page is one app (#1281), so it has one engine for all its views: the article draws its stills with the engine of the player, not with an engine of its own. The scenes are already in `bundle.json`, because the player needs them. To draw the stills of a chapter, the build worker draws its scene, the render worker paints the frames to PNG images, and the page keeps them in RAM and puts them on the page (#1265, and the slides of #1262 later). The server draws nothing either: `aula web` serves the same files as `aula site` (ADR 04).

## Why

Rendering every paragraph of every video at build time makes `aula site` slow in proportion to the size of the series: each chapter rendered on the narrator's clock and each frame encoded to a file, for pictures most readers never open. It also duplicates, in Node, work the browser already does to play the video. Bundling is the fast path: the build reads the projects and writes their text; drawing happens once, on the reader's machine, for the paragraphs the reader actually reaches, with the engine that is already open.

## Consequences

- A page that shows pictures needs JavaScript and the engine. The article needs JavaScript (#1281): the app renders its text from `article.json`, before the engine is ready.
- The site output holds no picture files to clean up, name or keep in sync with the bundle.
- A new kind of picture is a new call to the browser engine (a buffer in RAM), never a new build-time render.
