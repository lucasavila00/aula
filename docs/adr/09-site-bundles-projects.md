# ADR 09: The site builds no media; the browser draws each picture on demand

## Decision

`aula site` and `aula web` build no media: no image, no video and no audio. This rule has no exception. They are fast: they bundle the projects and write their pages. The engine makes the site list (`site-<build id>.json`), the manifest of each video bundle and `llms.txt`; `siteFiles` (`packages/aula-cli/src/site.ts`) reads them, the app page at the path of each route (ADR 04), the Markdown files, and the `media/` of each video bundle, which has only copies of the files that its code imports. No command renders a chapter, draws a frame or encodes a picture for a site. The server draws nothing either: `aula web` serves the same files as `aula site` (ADR 04).

The browser draws each picture that a page shows, on demand, with the renderer that plays the video. The page is one app (#1281), so it has one engine and one painter for all its views. The build worker runs the code of the bundle and gives a scene. The render worker paints the frames of the scene to PNG images (`paintStills`, with the sampler and the painter of the player). The page keeps the images in RAM and shows them. The main thread loads no engine. A picture is drawn when the viewer reaches it, not before.

This rule applies to each picture of the site:

- **The article** (#1265): one still for each paragraph.
- **The slides** (#1262): one slide for each paragraph.
- **The thumbnails** (#1642): the cards of the landing page and of the series pages. A video gives its thumbnail as code, `AulaVideo({ thumbnail: () => import("./thumbnail.ts") })`: a module whose `AulaThumbnail` gives one mobject, drawn as one frame. The page imports the entry and calls the thunk ([ADR 16](16-lazy-entries.md)).
- **Each later picture.** A new kind of picture is a new request to the build worker and a call to `paintStills`. It is never a file that a build writes.

Thus a page has no `og:image`. A crawler runs no JavaScript, so that tag needs a picture file, and the site has none. `og:title` and `og:description` are text, and they stay.

The commands that an author or a viewer runs for one video can write media: `aula preview` writes PNG stills for the agent, and `aula export` writes an MP4 file. They are not the site.

## Why

A build that draws pictures is slow in proportion to the size of the library: each chapter is drawn on the clock of the narrator and each frame is encoded to a file, for pictures that most readers never open. A build that writes thousands of PNG files is not acceptable. It also does in Node the work that the browser already does to play the video, so there are two renderers to keep the same. The bundle is the fast path: the build reads the projects and writes their text. The drawing occurs one time, on the computer of the reader, for the pictures that the reader reaches, with the engine that is already open.

## Rejected options

- **Stills of the article that `aula site` renders in Node:** the build time grows with each paragraph of each video.
- **`<video>/poster.png` that `siteFiles` draws in Node**: it gave `aula site` and `aula web` a narrator, a clock and a PNG encoder, and a cache to hide their cost.
- **A frame of a chapter as the thumbnail:** it needs the clock of the chapter, and the picture changes when the chapter changes. An explicit thumbnail is one small function with no clock.
- **An `og:image` from a picture file that the site writes:** it is the same build work. One picture for the whole site is a setting that nothing needs.

## Consequences

- A page that shows pictures needs JavaScript and the engine. The article needs them too (#1281, #1283): the app renders its text from the loaded video, as the player does.
- The site output holds no picture files to clean up, name or keep the same as the bundle.
- The time of `aula site` and of `aula web` does not grow with the number of pictures.
- A link to a page shows a title and a text in a preview, and no picture.
- `aula check` runs the code of each thumbnail, so Node catches its defects (ADR 10). It draws no file. `aula site` and `aula web` do not run it.
