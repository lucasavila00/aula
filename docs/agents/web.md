# Web app

The web app builds and plays the videos of a root in the browser. For the viewer, refer to [Watch and change](https://lucasavila00.github.io/aula/docs/watch/). The design is in [ADR 04](../adr/04-web-and-site.md), [ADR 06](../adr/06-player-buffer.md) and [ADR 10](../adr/10-node-catches-the-browser-reports.md).

| Build | What it does |
| --- | --- |
| `aula web` | Serves the app for the root. It bundles the videos in Node, serves the media and the model files, and rebuilds when a file changes. |
| `aula site <out>` ([A site](#a-site)) | Writes the same app as static files. |

The page narrates in the browser. The page is the same in both builds. The code is in `packages/aula-player`.

## Supported browsers

Chrome and Edge 132, Firefox 134, Safari and iOS Safari 18.2, and later (`packages/aula-project/src/browsers.ts`).

- The build lowers the syntax to this list and adds core-js polyfills (`virtual:polyfills`). Web APIs get no polyfill.
- `pnpm check:bundles` (CI lint job) runs es-check on the build.
- Playwright's WebKit is newer than real Safari. `tests/no-dispose.spec.ts` covers a browser with no `Symbol.dispose`.

## The page

- The page reads only the files of the root folder. A package that a video imports must be in the `node_modules` of the root or of the video.
- The page accepts some TypeScript that Node does not run. `aula check` and CI are the authority on what a chapter can contain.
- The player (`src/view.ts`) is a TypeScript island. React renders the side column and the article (`src/pages/`). Routes are in `src/pages/router.tsx` (TanStack Router).
- The React files use the React Compiler: write no manual `useMemo`, `useCallback` or `memo`. Tailwind classes use the page tokens (`--aula-*`) only; a class has no colour of its own.
- The player state is one pure function, `next(state, event)` in `src/playback.ts`. Effects are in `src/player.ts`. One audio worklet (`src/worklet.ts`) plays all the sound.
- Playback starts when 2 s after the position are ready. It holds when fewer than 2 s are ready. A chapter is ready when it is drawn, and a drawing needs the speech of each of its cues.
- The build runs in a worker. It makes the chapters near the position, and drops the drawings and audio outside 30 s before to 180 s after.
- No sound plays before a click. The browser does not allow it.
- A build error shows the diagnostic with its `file:line:col`. A chapter that fails stops its video. Any other error stops the app and shows the error screen ([Errors](./development.md#errors)).
- The page does not show timing warnings. Run `aula timeline` to see them.
- The text of the app comes from one catalog per language (`aula-video`, `src/ui-catalog/`). The root's `language` picks it. To add a language, add one catalog beside `en.ts` and one entry in `ui-catalog/index.ts`.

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
- The `id` of a video or a series is its URL. The ids of a root are one namespace: two with one id are an error. Titles can repeat.
- The number of a video is its place in its series. Do not write a number in a title.
- The player shows the series of its video. "Next" is the next video of the series, then the first video of the next series.

## Draft videos

A draft is `AulaVideo({ draft: true, … })`. `aula check`, `aula web` and `aula site` skip it unless you pass `--include-drafts`.

`draft: true` hides a video. It does not make it private. The site files still contain its code, because the entry module imports it. To keep a video out of a site, remove its import.

Fixtures named `*-draft` are finished fixtures, not drafts.

## Edits

When you save a file, `aula web` rebuilds without a reload and keeps the position. It narrates only the cues whose words changed.

## The narrator

The page runs aula-voice in a worker ([Narration](./narration.md)).

- Only a page that plays a video downloads the weight file: the player, the article and the slides. On such a page, the download starts at the first byte of the HTML (`voiceScript` of `src/narrator/early.ts`: a lazy of a `Lazy.scope`, bundled into the head). The landing page and the page of a series do not download it. A move from them to a video starts the download. The page downloads it once and shares it with the workers.
- Each cue is a task on the page's worker pool (`src/services.ts`, [The worker pool](./development.md#the-worker-pool)). The page uses at most 2 narrator workers.
- The build compares each speech with the clock of its cue. A difference stops the app ([Reproducibility](./narration.md#reproducibility)).
- A Phonon voice runs only on a [cross-origin isolated](#cross-origin-isolation) page. Its files download on first use and stay in Cache Storage. Its first cue runs on the thread build (`cue-threads`).
- A failed voice download stops the app. There is no fallback voice.

## The settings

The player keeps eight settings (`packages/aula-player/src/settings.ts`): narrator, captions, caption colours, spoken word, speed, pauses, music mix and mode. Each is one of two choices:

- **The video's value.** The page keeps no key. The value comes from the theme:

| Setting | Theme field | Default |
| --- | --- | --- |
| Narrator | `theme.narration.narrator` | `aula/aula` |
| Captions | `theme.captions` (`on`, `size`, `colors`) | on, medium, white on dark |
| Pauses | `theme.narration.paragraphPauseSeconds`, `sentencePauseSeconds` | 2 s, 1 s |
| Mode | `theme.mode` (forces the mode) | the browser's mode |
| Spoken word, speed, music mix | none | off, 1×, `MUSIC_MIX` |

- **The viewer's value.** A pick keeps a key in `localStorage`, after the path of the site root (`/aula/en/aula.mode`). Use `siteStore` of `settings.ts` to read and write them.

Rules for the kept keys:

- A kept shape is a public contract. Never give an old key a new meaning. A new field is optional. A new shape gets a new key.
- The player ignores a value that it cannot parse, and keeps the key.

The pauses and the music mix settings change only the player. `aula export` always uses the theme and `MUSIC_MIX`.

### The colours of the page

The page takes two colours from the theme of the video that plays:

- `theme.page.accent`: the accent (`--aula-accent`). `aula check` gives `accent-contrast` when its contrast is below 4.5:1.
- `theme.picture.background`: the player box (`--aula-stage`).

`PAGE_TOKENS` of `aula-engine` has the page tokens of each mode. A series that wants one look for its site gives `page` in the root theme.

## The speed

The Speed setting is 1× to 2× (`SPEEDS`). Only the speech goes faster. The engine stretches it with no change of pitch (`crates/aula-stage/src/stretch.rs`). The music and the camera stay at 1×. `aula export` is always at 1×.

## Cross-origin isolation

Phonon needs a cross-origin isolated page. The code is in `packages/aula-player/src/isolation/`.

- `aula web` sends `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Embedder-Policy: require-corp` and `Cross-Origin-Resource-Policy: same-origin` (`packages/aula-cli/src/web/server.ts`).
- A static host cannot send headers. A service worker (`isolation.js`) adds them, and the page reloads once (`sessionStorage` flag `aula-isolation-reload`).
- The page loads every file from its own origin, except the model files and stems, which it fetches with CORS. A file of a chapter is an import, never a URL. `packages/web-tests/tests/isolation.spec.ts` checks it.
- When the page cannot be isolated, it shows an error screen and plays nothing. There is no fallback.

## A site

`aula site <out>` writes a website of the root as static files ([`site`](./cli.md#site)).

- Deploy the whole output folder. Do not depend on a file name inside it.
- The public website: on each push to `main`, the Pages workflow builds the homepage and the docs pages (`packages/aula-homepage`) at the root and runs `aula site` in `projects/<lang>` for each language under `/<lang>/`. Each root is its own workspace package (`aula-videos-<lang>`).
- The root of a library is its landing page. Each series of a library has a page at `<site>/<series>/`.
- A video is at `<site>/<video>/`, where `<video>` is its id. aula never changes or redirects an id: keep ids stable.
- Each video also has views, if its theme leaves them on:

| View | URL | Theme switch |
| --- | --- | --- |
| Article | `<video>/article/` | `page.article` |
| Slides | `<video>/slides/` | `page.slides` |
| Markdown | `<video>/index.md`, and `llms.txt` at the root | `page.article` |

- The article and the slides render in the browser from the loaded video. No program writes their pictures.
- Anchors are `#c<n>` (chapter) and `#c<n>p<m>` (paragraph).
- A path that is not a file gets the host's 404. There is no fallback page.
- `--base <path>` sets the `<base>` of the page. URLs are relative, so no base is needed on most hosts.
- Cache headers: send `Cache-Control: no-cache` for `index.html`, `bundle-<id>.json`, `media/`, `<video>/index.md`, `llms.txt` and `isolation.js`. Send a long `max-age` with `immutable` for `assets/`.

## The model file

The weight file and the music stems are not in the site or in the npm package. Each has one host, which serves `<host><sha256>/<file>`:

- aula-voice: `https://aula.lucasavila.com/aula-voice/models/aula-voice/` (`AULA_VOICE_HOST`).
- Stems: `https://aula.lucasavila.com/aula-ost/stems/` (`MUSIC_HOST`).

- `aula web` serves them from the CLI's asset cache at `/aula-assets/<sha256>/<file>`, so it works offline after the first download.
- `aula site --copy-assets` copies them into `aula-assets/`: aula-voice, the voices in `bundle.voices` of `aula.json`, the files of the tagger of a pt-BR or es video, and the stems of the videos. A voice that a video uses and that `bundle.voices` does not list stops the build.
- The page keeps each file in Cache Storage by its URL and checks its SHA-256 (`src/asset-cache.ts`, `src/asset-check.ts`). A new file gets a new URL.
- A page that is not a secure context (http on a LAN address) has no Cache Storage and does not check the SHA-256.
- The player loads all the stems of a video before its first play.
