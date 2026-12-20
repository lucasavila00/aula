# Web app and site

The web app builds and plays the videos of a repository in the browser. For the viewer, refer to [Watch and change](https://lucasavila00.github.io/aula/docs/watch/).

| Build | What it does |
| --- | --- |
| `aula web` | Serves the app for the repository. It bundles the videos in Node, serves the media and the model files, and rebuilds when a file changes. |
| `aula site <out>` ([A site](#a-site)) | Writes the same app as static files. Optional cloud arguments narrate, write the metadata file of [contract 1](./build.md), and draw thumbnails. |

The page narrates in the browser. The page is the same in both builds.

## The page

- Supported browsers: Chrome and Edge 132, Firefox 134, Safari and iOS Safari 18.2, and later.
- The page reads only the files of the repository folder. A package that a video imports must be in the `node_modules` of the repository or of the video.
- The page accepts some TypeScript that Node does not run. `aula check` is the authority on what a chapter can contain.
- No sound plays before a click. The browser does not allow it.
- A build error shows the diagnostic with its `file:line:col`. A chapter that fails stops its video. Any other error stops the app and shows the error screen.
- The page does not show timing warnings. Run `aula timeline` to see them.
- When you save a file, `aula web` rebuilds without a reload and keeps the position. It narrates only the cues whose words changed.

## The order of the videos

The entry module gives the videos and their order. It exports one of three values:

- `AulaLibrary({ id, title, description, series })`: the site is a library. The root shows the landing page, with one row for each series.
- `AulaSeries({ id, title, description, videos })`: the site is one series. The root shows the page of the series.
- `AulaVideo`: the site is one video. The root shows its player.

```ts
// course/index.ts
import { AulaLibrary } from "@beff/aula";
import basics from "./basics/index.ts"; // AulaSeries({ id: "basics", title: "Basics", videos: [rows, moves] })
import extras from "./extras/index.ts";

export default AulaLibrary({ id: "course", title: "A Course", series: [basics, extras] });
```

- A library holds only series. A series holds only videos.
- The order of `series` and `videos` is the order of the site. Folder and file names do not change it.
- The `id` of a video or a series is its URL. The ids of a repository are one namespace: two with one id are an error. Titles can repeat.
- The number of a video is its place in its series. Do not write a number in a title.
- The player shows the series of its video. "Next" is the next video of the series, then the first video of the next series.

## Draft videos

A draft is `AulaVideo({ draft: true, … })`. `aula check`, `aula web` and `aula site` skip it unless you pass `--include-drafts`.

`draft: true` hides a video. It does not make it private. The site files still contain its code, because the entry module imports it. To keep a video out of a site, remove its import.

## The settings

The player has eight settings: narrator, captions, caption colours, spoken word, speed, pauses, music mix and mode. A setting has the video's value or recommendation until the viewer picks another. It comes from the theme:

| Setting | Theme field | Default |
| --- | --- | --- |
| Narrator | `theme.narration.narrator` | the recommended voice (the default voice of the language by default: `aula/emma`, `aula/dora-pt` or `aula/dora-es`) |
| Captions | `theme.captions` (`on`, `size`, `colors`) | on, medium, white on dark |
| Pauses | `theme.narration.paragraphPauseSeconds`, `sentencePauseSeconds` | [Pauses](./narration.md#pauses) |
| Mode | `theme.mode` (forces the mode) | the browser's mode |
| Spoken word, speed, music mix | none | off, 1×, aula's mix |

- The speed is 1× to 2×. Only the speech goes faster, with no change of pitch.
- The pauses, the speed and the music mix change only the player. `aula export` always uses the theme, 1× and aula's mix.

The page takes two colours from the theme of the video that plays:

- `theme.page.accent`: the accent. `aula check` gives `accent-contrast` when its contrast is below 4.5:1.
- `theme.picture.background`: the player box.

A series that wants one look for its site gives `page` in the repository theme.

## A site

`aula site <out>` writes a website of the repository as static files ([`site`](./cli.md#site)).

- Deploy the whole output folder. Do not depend on a file name inside it.
- The root of a library is its landing page. Each series of a library has a page at `<site>/<series>/`.
- A video is at `<site>/<video>/`, where `<video>` is its id. aula never changes or redirects an id: keep ids stable.
- Each video also has views, if its theme leaves them on:

| View | URL | Theme switch |
| --- | --- | --- |
| Article | `<video>/article/` | `page.article` |
| Slides | `<video>/slides/` | `page.slides` |
| Markdown | `<video>/article/#markdown`, and `llms.txt` at the root | `page.article` |

- Anchors are `#c<n>` (chapter) and `#c<n>p<m>` (paragraph).
- A path that is not a file gets the host's 404. There is no fallback page.
- `--base <path>` sets the `<base>` of the page. URLs are relative, so no base is needed on most hosts.
- `--narration` narrates the site in this build. `--narrator-url <url>` is the base URL of the narration service of the host. It needs `--narration`. `--narrator-url` without `--narration` is a wrong argument. The player reads `aula-host.json`.
- `--json-metadata <file>` writes the metadata file of [contract 1](./build.md), with the snapshot. A check error is then not a failed command: the file has the errors, and the exit code is 0.
- `--thumbnails <folder>` draws a PNG of each video into `<folder>/<id>.png`. The PNG is outside the site. With `--json-metadata`, each video of the metadata file has that path in `thumbnail`. Without `--thumbnails`, `thumbnail` is `null`.
- A plain `aula site` draws no picture. The site draws its thumbnails in the browser.

### The files of a site

| Path | Kind | What it has |
| --- | --- | --- |
| `aula-npm/` | npm | The player, `lite.html` and the license texts. The same files for each repository. |
| `aula-cdn/<key>` | CDN | A copy of a CDN file. Only with `--copy-cdn`. The path is the key of aula's CDN. |
| `isolation.js`, the pages, `site-<build>.json`, `<video>/`, `llms.txt` | User content | Always. |

`isolation.js` stays at the site root: a service worker controls only the pages below its own folder.

The URL of a CDN file is a base and its key: aula's CDN, `aula-cdn/` of the site, or `aula-cdn/` of the install of `cloud` in `aula.json`.

The bundle of a video has these files:

| Path | What it has |
| --- | --- |
| `<video>/aula-bundle.json` | The manifest: `format`, the `aula` version, the `id`, `title`, `description`, `language`, `narrator`, `music`, `views` and `chapters` of the video, the `entry` file of its code, and each file of the bundle with its `sha256` and its `bytes`. |
| `<video>/code/` | The code of the video, its source maps, and a module for each package that the player gives it. |
| `<video>/media/` | The files that the code of the video imports: pictures, clips and fonts. |

- A bundle folder has the same bytes at every URL. Its code names no path of the site: the player gives it its packages. The site list gives the URL of each bundle folder, so a bundle can be at any path or on another host. A bundle on another host needs the CORS and `Cross-Origin-Resource-Policy: cross-origin` headers.
- The player reads only a manifest of its format and its aula version. Another format or another version is an error: make the site again with the same aula.
- `aula web` serves the same bytes for each file of a bundle.

### Cache headers

| Files | `Cache-Control` |
| --- | --- |
| `index.html`, `site-<build>.json`, `<video>/aula-bundle.json`, `<video>/code/`, `<video>/media/`, `llms.txt`, `isolation.js` | `no-cache` |
| `aula-npm/` | a long `max-age`, with `immutable` |
| `aula-cdn/` | a long `max-age`, with `immutable` |

### Phonon voices on a static host

A Phonon voice needs a cross-origin isolated page. A static host cannot send the headers, so a service worker (`isolation.js`) adds them, and the page reloads once. When the page cannot be isolated, it shows an error screen and plays nothing.

## The model file

The weight file of the narrator's aula voice (aula-voice, about 17 MB, Apache-2.0) and the music stems are not in the site or in an npm package. aula's host serves each at `<sha256>/<file>` of its folder. The site list (`site-<build>.json`) has the URL of each hosted file of the site.

- The CLI downloads them into the asset cache ([Files](./cli.md#files)). A failed download stops the command.
- `aula web` serves them from the asset cache at `aula-cdn/<key>`, so it works offline after the first download.
- `aula site --copy-cdn` copies them into `aula-cdn/<key>`: the default aula voice of the repository's language, the voices in `bundle.voices` of `aula.json` (including their aula voices), the files of the tagger of a pt-BR or es video, and the stems of the videos. A voice that a video uses and that `bundle.voices` does not list stops the build.
- The page keeps each file in Cache Storage and checks its SHA-256. A page that is not a secure context (http on a LAN address) has no Cache Storage and does not check the SHA-256.
- Only a page that plays a video downloads the weight file. A failed download stops the app. There is no fallback voice.
