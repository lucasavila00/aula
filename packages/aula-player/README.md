# @beff/aula-player

## What it is

The video player of aula: the web page that plays the videos that `aula build` saved, with their article, their slides and the lists of a site. It is an app: it opens the network, the storage of the browser, the audio device and workers.

It knows the words of a site: video, chapter, caption, slide, playlist, narrator. It is a page with no video in it. A host gives it the list of the videos and serves the files.

It is private. The `aula` program contains the build (`packages/aula-cli/scripts/build-bare.ts`): `aula build` copies it into each static site, and `aula player` writes it into a folder for a server.

## What it refuses

- **The code of a video.** The page reads saved scenes, sounds and times. It runs no chapter.
- **A feature of aula-cloud.** A button for a comment looks right next to the video. But the player only plays: it sends an event, and the web app does the rest ([ADR 53](../../docs/adr/53-the-player-plays-the-web-app-does-the-rest.md)).
- **A top bar.** A host that needs one draws it in its own page, above the frame of the player.
- **A text or a colour from the host.** The page has a catalog for each language, and the colours of `aula-ui`.
- **A decision that Rust has.** Which bytes to load next, where a caption breaks and how loud the music is come from `aula-sampler`. The mix that a viewer did not change is the constant `DEFAULT_MIX` of `aula-engine`, from `aula-sound`.

## What it exports

A host uses the built pages:

| Export | What it is |
| --- | --- |
| `./site/index.html` | The page of a site, with the other files of the build next to it |
| `./site/.player.json` | The names of the pages and of the files of the voice, for `aula build` and `aula player` |
| `./sounds.html` | The page of the sounds of `aula speak` and `aula music`, in one file |

The other exports are for the Storybook, the tests and the checks of this repository, which show or check a part of the page:

| Export | Who needs it |
| --- | --- |
| `./skeleton`, `./markup`, `./ui-catalog`, `./settings`, `./classes` | The Storybook draws the loading screen and the controls with no player, with their texts, the keys of their settings and their styles |
| `./playback` | A test of the seek bar reads the limits of the playback |
| `./browsers` | `pnpm check:bundles` checks the build for the oldest browsers |
| `./index.html`, `./lite.html` | The boundary test reads the two templates |

## What it does not do

| Work | Who does it |
| --- | --- |
| Make the scenes, the sounds and the times, and write the page of each video | `aula build`: [`aula-runtime`](../../crates/aula-runtime) and [`aula-site`](../../crates/aula-site/README.md) |
| Say what to load, sample a scene, mix the sound and place a caption | [`aula-sampler`](../../crates/aula-sampler/README.md) |
| Speak, keep the files of the voice, and play samples | [`@beff/aula-voice`](../aula-voice/README.md) |
| The colours, the icons, the rows of videos and the error screen | [`aula-ui`](../aula-ui/README.md) |
| The top bar, the comments and the drafts around a video | [`aula-cloud-client`](../aula-cloud-client/README.md) |

## The files of the build

`vite build` makes the player full and the player lite in `dist/site/`. The files of the player go into `aula-npm/`. Only `index.html` stays at the root. A `<hash>` is of the content of its file ([ADR 44](../../docs/adr/44-each-name-has-a-hash.md)): `nameFiles` of `aula-ui/web-build` gives the names after the build, and the code gets the name of each file that it loads by URL as a constant (`src/file-names.d.ts`).

A second build (`vite.sounds.config.ts`) makes `dist/sounds/sounds.html`. A person opens it from the disk, so its script and its stylesheet are in the file. `sounds_page` of `crates/aula-runtime` fills its slots.

| File | What it is |
| --- | --- |
| `index.html` | The page template, with the slots `{{aula:lang}}`, `{{aula:title}}` and `{{aula:data}}`. It has the text of each language and shows the text of its `lang`. `player_page` of `crates/aula-site` fills it. |
| `aula-npm/full-<hash>.html` | The player full for a host that writes the page of a video, as aula-cloud: `index.html` with no slot (`hostPage` of `vite.ts`). The host adds a `<base>` at the player folder and the `aula-start` element (`src/page-start.ts`). |
| `aula-npm/lite-<hash>.html` | The player lite: the player of one video of aula-cloud in a sandboxed `srcdoc` frame of any origin (`src/main-lite.ts`). Its host makes each `src` and `href` absolute at the player folder (no `<base>`) and adds the `aula-start` element (`src/page-start.ts`). |
| `aula-npm/assets/<name>-<hash>.<ext>` | The player JS, the WebAssembly of the sampler and of the voice, the fonts and the data files. |
| `aula-npm/third-party-licenses-<hash>.md` | The license texts of the packages that the build inlines. |
| `aula-npm/third-party-licenses/<name>-<hash>.<ext>` | The license texts of the other code and data in the files. |
| `.player.json` | The names of the pages `full` and `lite`, and of the files that only a page whose browser speaks loads (`live`), for `aula build` and `aula player`. They do not copy this file. |

The page of a site reads the site list that its data names, and the saved files of `aula-mix/`. On aula-cloud, the page has all that the player needs to start (`aula-start`, `src/page-start.ts`): it asks for no list.

## Player full and player lite

The two pages share one code: the same components and the same `createApp` of `src/services.ts`. `PageEntry.page` names the page. The player lite leaves features out; it has no copy of a feature.

| | Player full | Player lite |
| --- | --- | --- |
| Where | A site, the web app of aula-cloud | The card of the tool `show` of aula-cloud in Claude |
| Page | `index.html` (`src/main.ts`); on aula-cloud, `full-<hash>.html` | `lite-<hash>.html` (`src/main-lite.ts`), at `/aula-npm/<aula version>/` of aula-cloud |
| Narrator | On a dynamic page, the voice of aula for the language. On a prebuilt page, the prebuilt voices of the video | The prebuilt voices of the video |
| The code and the model of the voice | Only on a dynamic page, whose data has `live` | Never. `live` of `.player.json` lists the files of this code, and `test/vite.test.ts` checks the list |
| Cache Storage | Yes, only on a dynamic page | None: an opaque origin, the HTTP cache only, settings in memory |
| A missing sound of a prebuilt voice | An error that names the file | An error that names the file |
| Other settings (captions, speed, theme) | The same components | The same components |

The sound of a player is [dynamic or prebuilt](../../docs/adr/64-a-player-is-dynamic-or-prebuilt.md). Each page has the same data (`PageStart` of `src/page-start.ts`), and one code path for the picture. No code of a video runs in it.

Only a prebuilt page of a video with two or more prebuilt voices has a choice of the narrator. The player keeps a viewer's pick for each video that has the voice. **Use initial** returns to the initial narrator.

## How it works

| Part | Code |
| --- | --- |
| The player | `src/view.ts`, a TypeScript island. React renders the pages around it (`src/pages/`) with Kumo's components ([ADR 37](../../docs/adr/37-one-design-system.md)). The routes are in `src/pages/router.tsx` (TanStack Router). The page of a video loads React after its first picture, or when the viewer opens a menu. Each other page loads it at once (`src/app.ts`). A file that loads before the first picture is in `FIRST_LOAD` of `packages/web-tests/site-names.ts`: a test limits the size of all of them. |
| The loading screen | `src/splash/skeleton.ts`: the empty shape of the page, with a spinner after 500 ms. The player lite has only the box of the video. The skeleton uses the classes of `src/layout.ts`, as the page does: put a class that gives a part its place or size there. |
| The site list and titles | `src/library.ts`, `src/views.ts`: the order of a site and the title of each video, the view list and the labels of the views. |
| The slides | `src/slides.ts`: the slides of a video, their text scene and the navigation of the slides view. |
| The player state | One pure function, `next(state, event)` in `src/playback.ts`. The effects are in `src/player.ts`. |
| The sound | The sound output of [`@beff/aula-voice`](../aula-voice/README.md) plays all the sound. The sound is the clock. `src/feed.ts` sends it the pieces, and changes its samples into video seconds. `src/sound-worklet.ts` is the script of the worklet. |
| The settings | `src/settings.ts`. A viewer's pick keeps a key in `localStorage`, for example `aula.mode`. The sites of one origin share the keys. |
| The next video | `counted` of `src/ui/state.ts` starts and stops the countdown at the end of a video. `choose` of `src/app.ts` is the one way to open a video: a click and the end of the countdown both use it. `load` of `src/app.ts` gets the next video before a person opens it. When that load fails, it gives an `Either`, and not an error of the page: the person still watches this video. |
| The voice | `src/voice.ts` starts the voice of [`@beff/aula-voice`](../aula-voice/README.md) in a worker (`src/workers/voice-worker.ts`): one copy of the model speaks one sentence at a time. `voiceScript` of `early.ts` starts the weight download at the first byte of the HTML. |
| The player lite | `src/main-lite.ts`: the same app with other capabilities (`PageEntry` of `src/services.ts`). Its worker starts from a `blob:` URL. It has no router: it plays one video. |
| A file of the player | `src/player-file.ts` loads each one after the entry script, in the page and in a worker. The build (`vite.ts`) puts it around each `import()`. A file that does not load is a `FileError`, which goes to the handler of the page. |
| The events for the host | `src/player-events.ts`: `src/app.ts` sends an event when another page is open and when a file did not load. The entry gives the one handler, picked by the element `aula-start` ([ADR 43](../../docs/adr/43-a-new-version-loads-in-full.md)). |
| The handler of a static site | `src/site-version.ts` compares the open page with the server and loads the page in full. `versionScript` of `early.ts` calls it too, inline in the head, when a file of the first load is missing. |
| The mode of the page | `src/page-mode.ts`: light or dark, from the browser, or on aula-cloud from the web app that shows the frame. |
| The page around a frame | `src/frame-host.ts`: the messages with the page that shows the frame. It sends a missing file and the press of the write button, and gets the mode, what a person can write on the video, and the sentence to go to ([the contract](../../docs/contracts/build-play.md#the-messages-of-a-player-in-a-frame)). |
| The model files | `keptFile` of `@beff/aula-voice` keeps each file in Cache Storage by its URL and checks its SHA-256. A new file gets a new URL. |
| The text of the app | One catalog per language (`src/ui-catalog/`), with the text of the loading screens. No host gives a string. To add a language, add a catalog beside `en.ts` and an entry in `ui-catalog/index.ts`. |

- The paint worker (`src/workers/paint-worker.ts`) loads the saved files, mixes the sound and paints the frames. The bitmap worker (`src/workers/bitmap-worker.ts`) makes the bitmaps of the pictures for it. A chapter counts as ready only when the paint worker has them. The page keeps the DOM, the frame clock and the sound.
- `src/saved/loader.ts` does the requests around the position, and asks the voice for the next sentence. The sampler ([`aula-sampler`](../../crates/aula-sampler)) decides them: [ADR 06](../../docs/adr/06-player-buffer.md) has the rules. `src/saved/host.ts` answers the messages of the page (`src/saved/protocol.ts`).
- Playback starts when 2 s after the position are ready, and holds when fewer are ready.
- The page loads every file from its own origin, except the model files and stems (CORS). `packages/web-tests/tests/site.spec.ts` checks it.

## Rules

- The React files use the React Compiler: write no manual `useMemo`, `useCallback` or `memo`. Tailwind classes use the page tokens (`--aula-*`, `PAGE_TOKENS` of `aula-ui`) and the `kumo-*` tokens bound to them only.
- Each kept `localStorage` key has one shape. The player ignores a value that it cannot parse, and keeps the key. Until aula v1, a changed shape changes in place. From aula v1, a new shape gets a new key: the players of many releases on one origin share the keys.
- The build lowers the syntax to the browser list of `packages/aula-player/browsers.ts` and adds core-js polyfills (`virtual:polyfills`). Web APIs get no polyfill. `pnpm check:bundles` runs es-check on the build. `tests/no-dispose.spec.ts` covers a browser with no `Symbol.dispose`.
- Build it with `pnpm --filter @beff/aula-player build` (`pnpm install` does it too). `aula build` (`crates/aula-runtime/src/checking/building.rs`) writes the files of a site from the list of `crates/aula-site`; `player_page` of that crate fills each page.
- The build makes `assets/app-<hash>.css` with `stylesheet` of `aula-ui`, from the classes of the files that `classes.ts` names.
