# Web app

The web app builds and plays any video of a workspace in the browser. It has two builds of the same app:

- **`lonim web`** serves it for the workspace on your computer, with the workspace's files and a narration server.
- **The GitHub Pages build** runs fully in the browser. You open a workspace folder on your computer, and the page builds and plays its videos without a server.

```bash
pnpm lonim web
pnpm lonim web --port 8080
```

- `--port N` sets the port. The default is a free port.

The command prints the address (`http://127.0.0.1:<port>/`). It listens only on `127.0.0.1`. Ctrl-C stops it.

## The page

The page lists the projects of the workspace's entry module. A move that is still `todo` holds the picture, so a draft plays as an animatic. Each build loads the entry module again, so edits show without a restart.

One click builds and plays the video, in the page:

1. The page bundles the workspace's entry module and the kit with esbuild-wasm, and runs them on the engine's WebAssembly component.
2. The narrator speaks the video one chapter at a time, from the engine's narration script (the title, then each chapter's heading and paragraphs), the same script that `lonim narrate` speaks. The page keeps each narrated chapter in the browser (OPFS), keyed by its text, so an unchanged chapter is not narrated again.
3. When the narration of a chapter exists, the page builds its Lottie file.
4. The player plays the whole video as one timeline. The narration audio is the clock.
5. A seek into a chapter that is not built makes the page build that chapter next.

When the build fails, the page shows the diagnostic, with the `file:line:col` of the workspace's file, as the CLI does. esbuild strips types a little more permissively than Node's type stripping: the CLI and CI, under Node, stay the authority on what a chapter may contain.

## Edits

The page rebuilds after you save a file, without a reload:

1. `lonim web` watches the folders of the files that the page read, also linked packages such as the kit. When files change, it waits for 0.1 seconds without changes, then sends a `changed` event with the changed paths over server-sent events (`GET /changes`). The Pages build checks the files that it read once a second.
2. The page bundles the workspace again and goes over every chapter again, from the playback position. A chapter whose spoken text did not change keeps its narration. Its picture is made again.
3. A chapter is replaced only when its narration or its picture differs. The player loads it again and keeps the playback position.

When the workspace does not load, the page shows the error until the next change.

## Settings

The Settings button chooses the narrator:

- **WebGPU**: Kokoro v1.0 (ONNX, full precision) with the `bf_emma` voice, in a Web Worker of the page, through Transformers.js. The first use downloads the model (approximately 330 MB) into the browser's cache.
- **Server**: a narration server at a URL, such as `lonim web` (see [the narration API](#the-narration-api)).

Each build has a default: `lonim web` uses its own narration API, and the Pages build uses WebGPU. Save keeps your choice in the browser. Reset goes back to the default.

## The Pages build

The Pages build is published on each push to `main`. It needs a browser with the File System Access API to open a folder, and WebGPU for the WebGPU narrator: Chrome or Edge. With a local `lonim web`, choose Server in the settings and give its address: the narration API allows any origin.

To build it in a checkout:

```bash
pnpm --filter lonim-web-pages build
```

The build goes into `packages/lonim-web-pages/dist/`.

## Routes of `lonim web`

Each `GET` route also answers `HEAD`.

| Route | Description |
| --- | --- |
| `GET /` | The page: the web app. |
| `GET /assets/<file>` | The files of the page. |
| `GET /files/<path>` | A file of the workspace, by its path from the workspace root. A path with a part that starts with `.` is refused. |
| `GET /folders/<path>` | The subfolders of a workspace folder, as JSON. |
| `GET /changes` | Server-sent events: a `ChangeEvent` (JSON) each time files that the page read change. |
| `POST /speak` | The narration API. |

## The narration API

`POST /speak` speaks one text with Kokoro v1.0 and the `bf_emma` voice (MLX on Apple Silicon, ONNX Runtime's CPU provider elsewhere), one text at a time, each under the host's heavy lock. It allows any origin (CORS), so the Pages build can use a local `lonim web`.

The request body:

<!-- snippet: packages/lonim-cli/src/web/types.ts#SpeakRequest -->
```ts
// The HTTP API of `lonim web`: the narration route, which the web app (packages/lonim-app)
// calls in both of its builds, and the workspace's files. src/parsers.ts builds the server's
// Beff validators; the app builds its own from these same types.

/** `POST /speak`: the text to speak, and its speed (1 is normal; headings use 0.9). */
export interface SpeakRequest {
  text: string;
  speed: number;
}
```

The answer:

<!-- snippet: packages/lonim-cli/src/web/types.ts#SpeechWord,SpeakAnswer -->
```ts
/** One spoken word: its text, its character offset in the text, and its start and end in
 * seconds from the start of the audio. */
export interface SpeechWord {
  text: string;
  char: number;
  start: number;
  end: number;
}

/** The answer of `POST /speak`: mono samples at `sample_rate` (base64 of 32-bit little-endian
 * floats) and each word's time. */
export interface SpeakAnswer {
  sample_rate: number;
  samples: string;
  words: SpeechWord[];
}
```

The word times come from Kokoro's phoneme durations, with the rules of [narration](./narration.md). The WebGPU narrator uses the same rules.

## The packages

The app is `packages/lonim-app`, in TypeScript: the player, the in-browser build, the settings page, the narrators, the capability interfaces and one Tailwind CSS stylesheet. It has no entry file and does not touch the browser's globals: `startApp(window, defaults, files)` takes them from the entry file.

Each build is a package with only its entry file and its platform modules. The two differ only in their files module and their default settings:

| Package | Files module | Default narrator | Output |
| --- | --- | --- | --- |
| `packages/lonim-web-node` | `lonim web`'s routes (`src/files.ts`) | the server's narration API | `packages/lonim-cli/web/app/`, which the CLI package ships |
| `packages/lonim-web-pages` | a folder that you open, with its button (`src/folder.ts`) | WebGPU | `packages/lonim-web-pages/dist/` |

The Playwright tests in `packages/web-tests` play an example in Chromium in both builds. CI has no WebGPU: the tests of the Pages build choose a narration server and answer it with a fake narrator.
