# Web player

`lonim web` serves a local page that plays any video while it builds.

```bash
pnpm lonim web
pnpm lonim web --port 8080 two-columns two-columns-draft
```

- `--port N` sets the port. The default is a free port.
- The arguments are projects, by slug or index. The default is all the projects of the entry module.

The command prints the address (`http://127.0.0.1:<port>/`). It listens only on `127.0.0.1`. Ctrl-C stops it.

## The page

The page lists the projects. A move that is still `todo` holds the picture, so a draft plays as an animatic.

One click builds and plays the video:

1. The server narrates the video one chapter at a time.
2. When the narration of a chapter exists, the server builds the Lottie file of that chapter.
3. The player plays the whole video as one timeline. The narration audio is the clock.
4. A seek into a chapter that is not built makes the server build that chapter next.

The build holds the heavy lock for one chapter at a time, so another heavy job can run between two chapters. The page shows the lock that it waits for. When the build fails, the page shows the last lines of the log.

## Edits

The server imports the entry module one time when it starts. Then it watches the folder that holds the entry module and the modules that it imports, with all the folders below it. When a file changes, it waits for 0.1 seconds without changes, then:

1. It imports again only the modules that changed and the modules that import them. An unchanged module stays one instance, so the server knows which chapters changed.
2. Each build stops after its current chapter. A new build makes again the changed chapters and keeps the other built chapters.
3. The page gets a `changed` event in the progress answer. It loads the changed chapters again and keeps the playback position. You do not reload the page.

When the entry module does not import, the page shows the error until the next change. Packages, such as the kit, do not reload: restart the server after you change one.

## Routes

Each `GET` route also answers `HEAD`.

| Route | Description |
| --- | --- |
| `GET /` | The page: the web player. |
| `GET /assets/<file>` | The files of the page. |
| `GET /videos` | The list of videos, as JSON. |
| `POST /watch/<slug>` | Starts the build of a video. |
| `POST /watch/<slug>/seek?t=<seconds>` | Builds the chapter at that second next. |
| `GET /progress/<slug>` | The state of the build, as JSON. |
| `GET /files/<slug>/watch/<file>` | The narration (`NNNN.wav`) and the Lottie file (`NNNN.json`) of each chapter, with byte ranges. |

The `/videos` answer:

<!-- snippet: packages/lonim-cli/src/web/types.ts#Video,Videos -->
```ts
// The data `lonim web` exchanges with the page. src/parsers.ts builds the server's Beff
// validators; the page (packages/lonim-app) builds its own from these same types.

/** One video the page lists: a project. */
export interface Video {
  slug: string;
  title: string;
}

/** The `/videos` answer. */
export interface Videos {
  videos: Video[];
}
```

The `/progress/<slug>` answer:

<!-- snippet: packages/lonim-cli/src/web/types.ts#Chapter,Changed,Progress -->
```ts
/** One chapter of the player's timeline: the title card or a chapter. */
export interface Chapter {
  title: string;
  /** Its start, in video seconds. */
  start: number;
  /** True once it is built. */
  ready: boolean;
}

/** The event that tells the page that a workspace file changed: the server imported the
 * entry module again, and builds again the chapters whose scenes changed. */
export interface Changed {
  type: "changed";
  /** Grows by one with each change. */
  version: number;
  /** The chapters that the build makes again, by index (0 is the title card). */
  chapters: number[];
}

/** The `/progress/<slug>` answer. Before a build starts, only `building` and `step`. */
export interface Progress {
  building: boolean;
  step: string;
  published?: number;
  chapters?: Chapter[];
  duration?: number;
  /** The built spans, in video seconds: `[start, end]`. */
  ready?: [number, number][];
  /** The page's status line: what the build does now, empty when it is idle. */
  status?: string;
  /** The lock the build waits for. */
  waiting?: string;
  /** The last lines of the log, when the build failed or the entry module did not import. */
  error?: string;
  /** The last change of the workspace files. */
  changed?: Changed;
}
```

The page is a TypeScript app, `packages/lonim-app`. Vite builds it into `packages/lonim-cli/web/app/`, and the CLI package ships the build. The Playwright tests in `packages/web-tests` play an example in Chromium against this server.
