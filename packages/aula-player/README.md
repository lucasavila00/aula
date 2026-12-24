# @beff/aula-player

The web app of aula: the player, the build of a video in the browser, and the narrator in the browser. It is a shell. It has the DOM, the audio and the workers, and it asks the core packages for every decision.

Its one build (`vite build`) has two pages, the player full and the player lite. The player full (`src/main.ts`) is the page of the sites of `aula build` (ADR 04). The page reads its files from the site root: the site list that its data names, and the bundle folder of each video (its manifest, `code/`, `media/`) at the URL that the list gives. A page of a site of `aula build` reads the host data (`aula-host.json`, `src/host-data.ts`) when it opens: it loads the hosted files and the final sounds of the prebuilt voices from its URLs. The build writes into `packages/aula-cli/web/site/`. The player files go into `aula-npm/`. Only `index.html` and `isolation-<hash>.js` stay at the root. A `<hash>` is of the content of its file ([ADR 44](../../docs/adr/44-each-name-has-a-hash.md)): `nameFiles` of `aula-engine/web` gives the names after the build, and the code gets the name of each file that it loads by URL as a constant (`src/file-names.d.ts`).

It is private: the CLI holds the build, and `aula build` copies it into each site. The build is:

| File                                                | What it is                                                                                                                                                                                                                                                                                                                           |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `index.html`                                        | The page template, with no video in it: the slots `{{aula:lang}}`, `{{aula:title}}` and `{{aula:data}}`. It has the text of each language and shows the text of its `lang`. `player-page` of the engine fills it.                                                                                                                    |
| `isolation-<hash>.js`                               | The service worker of cross-origin isolation. A prebuilt site does not have it. It stays at the root. The page gives its name to `src/isolation/register.ts`.                                                                                                                                                                                                          |
| `aula-npm/lite-<hash>.html`                         | The player lite: the player of one video of aula-cloud in a sandboxed `blob:` frame of any origin (`src/main-lite.ts`). Its host makes each `src` and `href` absolute at the player folder (no `<base>`) and adds the `aula-lite` element: the lite start data of the contract (the site, the video and its page, `src/host-data.ts`). |
| `aula-npm/assets/<name>-<hash>.<ext>`               | The engine wasm, the player JS, the fonts, the data files and the list of the modules that the player gives a video (`provided-<hash>.json`).                                                                                                                                                                                        |
| `aula-npm/third-party-licenses-<hash>.md`           | The license texts of the packages that the build inlines.                                                                                                                                                                                                                                                                            |
| `aula-npm/third-party-licenses/<name>-<hash>.<ext>` | The license texts of the other code and data in the files.                                                                                                                                                                                                                                                                           |
| `.player.json`                                      | The names of the lite page and of the list of modules, for `aula build`. A site does not have this file.                                                                                                                                                                                                                             |

## Player full and player lite

The two pages share one code: the same components and the same `createApp` of `src/services.ts`. `PageEntry.page` names the page. The player lite leaves features out; it has no copy of a feature.

|                                                         | Player full                                                           | Player lite                                                                                                                    |
| ------------------------------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Where                                                   | A site, the web app of aula-cloud                                     | The card of the tool `show` of aula-cloud in Claude                                                                            |
| Page                                                    | `index.html` (`src/main.ts`)                                          | `lite-<hash>.html` (`src/main-lite.ts`), at `/aula-npm/<aula version>/` of aula-cloud                                          |
| Narrator                                                | The [narrators of the video](../../docs/contracts/build-play.md#play) | The prebuilt voices of the video. The same Narrator row and "Use initial" choice as the full player                              |
| Code and models of the voices | Only on a dynamic page: `liveVoices` (`src/narrator/live.ts`) is the one check, and it imports the code | Never. `voices` of `.player.json` lists the files of this code, and `test/vite.test.ts` checks the list |
| Isolation, service worker, Cache Storage                | Yes, only on a dynamic page | None: an opaque origin, the HTTP cache only, settings in memory                                                                |
| A missing sound of a prebuilt voice                     | An error that names the file                                          | An error that names the file                                                                                                      |
| Other settings (captions, speed, theme)                 | The same components                                                   | The same components                                                                                                            |

Both players follow the [narrator list for each video](../../docs/contracts/build-play.md#play). A player is [dynamic or prebuilt](../../docs/adr/64-a-player-is-dynamic-or-prebuilt.md). A site of `aula build --prebuilt` has the same data in its pages, and the player has one code path for the two (`prebuiltSite` of `src/host-data.ts`).

The player keeps a viewer's pick when the video offers it. **Use initial** returns to the initial narrator of the prebuilt page or, on a dynamic page, of the video's theme. If that voice is unavailable, the player shows an error and lets the viewer choose another voice. It never substitutes a voice.

## A host draws the top bar

The player draws no top bar. A host that needs one, such as aula-cloud, draws it in its own
page above the frame of the player. The player page is only the pages of the site: the video, the
article, the slides, all videos and a playlist.

## How it works

| Part                                 | Code                                                                                                                                                                                                                                           |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The player                           | `src/view.ts`, a TypeScript island. React renders the pages around it (`src/pages/`) with Kumo's components ([ADR 37](../../docs/adr/37-one-design-system.md)). The routes are in `src/pages/router.tsx` (TanStack Router).                    |
| The site list and titles             | `src/library.ts`, `src/views.ts`: the order of a site and the title of each video, the view list and the labels of the views.                                                                                                                  |
| The slides                           | `src/slides.ts`: the slides of a video, their text scene and the navigation of the slides view.                                                                                                                                                |
| The player state                     | One pure function, `next(state, event)` in `src/playback.ts`. The effects are in `src/player.ts`.                                                                                                                                              |
| The sound                            | One audio worklet (`src/worklet.ts`) makes all the sound. The sound is the clock.                                                                                                                                                              |
| The settings                         | `src/settings.ts`. A viewer's pick keeps a key in `localStorage`, for example `aula.mode`. The sites of one origin share the keys.                                                                                                             |
| The narrator                         | Each sentence is a task on the page's worker pool (`src/services.ts`), with at most 2 narrator workers. On a dynamic page, `voiceScript` of `early.ts` starts the weight download at the first byte of the HTML.                                                       |
| The player lite                      | `src/main-lite.ts`: the same app with other capabilities (`PageEntry` of `src/services.ts`). Each pool worker starts from a `blob:` URL. It has no router: it plays one video.                                                                 |
| Cross-origin isolation               | `src/isolation/`. Only for a dynamic page. On a static host, `isolation-<hash>.js` adds them and the page reloads once (`sessionStorage` flag `aula-isolation-reload`).                                                                                                 |
| A file of the player                 | `src/player-file.ts` loads each one after the entry script, in the page and in a worker. The build (`vite.ts`) puts it around each `import()`. A file that does not load is a `FileError`, which goes to the handler of the page.              |
| The events for the host              | `src/player-events.ts`: `src/app.ts` sends an event when another page is open and when a file did not load. The entry gives the one handler, picked from `host` of the page data ([ADR 43](../../docs/adr/43-a-new-version-loads-in-full.md)). |
| The handler of a static site         | `src/site-version.ts` compares the open page with the server and loads the page in full. `versionScript` of `early.ts` calls it too, inline in the head, when a file of the first load is missing.                                             |
| The mode of the page                 | `src/page-mode.ts`: light or dark, from the browser, or on aula-cloud from the web app that shows the frame. |
| The page around a frame              | `src/frame-host.ts`: the messages with the page that shows the frame. It sends a missing file and the press of the comment button, and gets the mode and the sentence to go to ([the contract](../../docs/contracts/build-play.md#the-messages-of-a-player-in-a-frame)). |
| The model files                      | `src/asset-cache.ts` and `src/asset-check.ts` keep each file in Cache Storage by its URL and check its SHA-256. A new file gets a new URL.                                                                                                     |
| The text of the app                  | One catalog per language (`src/ui-catalog/`), with the splash text. No host gives a string. To add a language, add a catalog beside `en.ts` and an entry in `ui-catalog/index.ts`.                                                             |

- The build runs in a pool worker (affinity `build`), and the frames in another (affinity `render`). The page keeps the DOM, the frame clock and the sound.
- A prebuilt player loads the final sound in parts of at most 10 seconds (`src/narrator/page-narrator.ts` does the requests, the engine decides them: ADR 06).
- Playback starts when 2 s after the position are ready, and holds when fewer are ready (ADR 06). The build drops the drawings and audio outside 30 s before to 180 s after the position.
- The build keeps the speech of each sentence of the video, and puts the pauses in when it draws a chapter ([ADR 59](../../docs/adr/59-speech-is-one-sentence.md)). A new pause asks for no speech.
- A Phonon voice runs its first sentence on the thread build (`speech-threads`). Its files stay in Cache Storage.
- The page loads every file from its own origin, except the model files and stems (CORS). `packages/web-tests/tests/isolation.spec.ts` checks it.

## Rules

- The React files use the React Compiler: write no manual `useMemo`, `useCallback` or `memo`. Tailwind classes use the page tokens (`--aula-*`, `PAGE_TOKENS` of `aula-engine`) and the `kumo-*` tokens bound to them only.
- Each kept `localStorage` key has one shape, and a changed shape changes in place. The player ignores a value that it cannot parse, and keeps the key.
- The build lowers the syntax to the browser list of `packages/aula-project/src/browsers.ts` and adds core-js polyfills (`virtual:polyfills`). Web APIs get no polyfill. `pnpm check:bundles` runs es-check on the build. `tests/no-dispose.spec.ts` covers a browser with no `Symbol.dispose`.
- Build it with `pnpm --filter @beff/aula-player build` (`pnpm install` does it too). `siteFiles` of `packages/aula-cli/src/build.ts` makes the files of a site from the list of `crates/aula-site`; each page is a `player-page`.
- The build copies the one Tailwind stylesheet of the repository (`generated/app.css` of `aula-ui`) as `assets/app-<hash>.css`; it runs no Tailwind itself.
