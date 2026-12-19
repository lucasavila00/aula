# @beff/aula-player

The web app of aula: the player, the build of a video in the browser, and the narrator in the browser. It is a shell. It has the DOM, the audio and the workers, and it asks the core packages for every decision.

Its one build (`vite build`, `src/main.ts`) is the page of the sites of `aula site`, which `aula web` serves too (ADR 04). The page reads its files from the site root: the site list that its data names, the bundle folder of each video (`aula-bundle.json`, `code/`, `media/`) at the URL that the list gives and, in `aula web`, the change events. The build writes into `packages/aula-cli/web/site/`.

## The npm package

Each version of aula publishes its player as `@beff/aula-player`, with the same version. The package is the whole build, with no dependency:

| File | What it is |
| --- | --- |
| `aula-player.json` | `{ "format": 1, "aula": "<version>", "hosted": { "<language>": [{ "url", "name", "sha256" }] } }`. A host refuses a player whose `format` it does not know. `hosted` lists, for each language (`en`, `pt-BR`, `es`), the hosted files that `aula check` and `aula site` of a repository in it load: a host that runs the CLI, such as aula-cloud, copies them. |
| `index.html` | The page template, with no video in it: the slots `{{aula:lang}}`, `{{aula:title}}` and `{{aula:data}}`. It has the text of each language and shows the text of its `lang`. |
| `assets/`, `isolation.js` | The engine wasm, the player JS, the fonts and the data files. |
| `third-party-licenses/` | The license texts of the code and the data in the files. |

A host copies the files, fills `index.html` with `player-page` of the engine (the language, the title of the video, the list of the videos and the base), and serves a bundle of the same version of aula. `@beff/aula-cloud` is such a host. `scripts/package.ts` makes the package in `dist/` (`publishConfig.directory`).

## A host can give a top bar

A host may put `<meta name="aula-host" content="/s/<id>/aula-host.json">` in the `<head>` of an HTML
page. The player downloads that URL once, parses its JSON with `Parsers.TopBarData` of `aula-ui`
and draws `TopBar` above the page, with the current video (or the title of the site on a list page)
as the last breadcrumb. The bar also has the signed-in user's profile menu, with the user's email
and developer mode. A page with no such element has no bar and makes no request. A framed page
(a player inside another page) skips the download and has no bar. A failed download or parse is an
error of the page. The bar is outside the player box, so full screen hides it.

## How it works

| Part | Code |
| --- | --- |
| The player | `src/view.ts`, a TypeScript island. React renders the side column and the article (`src/pages/`). The routes are in `src/pages/router.tsx` (TanStack Router). |
| The player state | One pure function, `next(state, event)` in `src/playback.ts`. The effects are in `src/player.ts`. |
| The sound | One audio worklet (`src/worklet.ts`) makes all the sound. The sound is the clock. |
| The settings | `src/settings.ts`. A viewer's pick keeps a key in `localStorage`, after the path of the site root (`/aula/en/aula.mode`). Read and write them with `siteStore`. |
| The narrator | Each cue is a task on the page's worker pool (`src/services.ts`), with at most 2 narrator workers. `voiceScript` of `early.ts` starts the weight download at the first byte of the HTML. |
| Cross-origin isolation | `src/isolation/`. `aula web` sends the headers (`packages/aula-cli/src/web/server.ts`). On a static host, `isolation.js` adds them and the page reloads once (`sessionStorage` flag `aula-isolation-reload`). |
| The model files | `src/asset-cache.ts` and `src/asset-check.ts` keep each file in Cache Storage by its URL and check its SHA-256. A new file gets a new URL. |
| The text of the app | One catalog per language (`src/ui-catalog/`), with the splash text. No host gives a string. To add a language, add a catalog beside `en.ts` and an entry in `ui-catalog/index.ts`. |

- The build runs in a pool worker (affinity `build`), and the frames in another (affinity `render`). The page keeps the DOM, the frame clock and the sound.
- Playback starts when 2 s after the position are ready, and holds when fewer are ready (ADR 06). The build drops the drawings and audio outside 30 s before to 180 s after the position.
- The build compares each speech with the clock of its cue. A difference stops the app.
- A Phonon voice runs its first cue on the thread build (`cue-threads`). Its files stay in Cache Storage.
- The page loads every file from its own origin, except the model files and stems (CORS). `packages/web-tests/tests/isolation.spec.ts` checks it.
- The CLI runs chapters with the user's Node, and the page loads the finished bundle that the Node build made with esbuild. aula does not define the TypeScript syntax of a chapter. Do not report the difference as a defect.

## Rules

- The React files use the React Compiler: write no manual `useMemo`, `useCallback` or `memo`. Tailwind classes use the page tokens (`--aula-*`, `PAGE_TOKENS` of `aula-engine`) only.
- A kept `localStorage` shape is a public contract. Never give an old key a new meaning. A new field is optional. A new shape gets a new key. The player ignores a value that it cannot parse, and keeps the key.
- The build lowers the syntax to the browser list of `packages/aula-project/src/browsers.ts` and adds core-js polyfills (`virtual:polyfills`). Web APIs get no polyfill. `pnpm check:bundles` runs es-check on the build. `tests/no-dispose.spec.ts` covers a browser with no `Symbol.dispose`.
- Build it with `pnpm --filter @beff/aula-player build` (`pnpm install` does it too). `siteFiles` of `packages/aula-cli/src/site.ts` makes the files of a site from the `site-files` list of the engine; each page is a `player-page`.
