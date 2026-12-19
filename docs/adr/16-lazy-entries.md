# ADR 16: A repository stays module-based; a lazy part is a dynamic `import()`

## Context

The page of a site draws the card of each video before the viewer plays one (#1642, #1676). It must not load the code of every chapter to do it.

## Decision

- aula is module-based: an `aula.json`, an entry module and what it imports. No folder is scanned, and no file is found by its name.
- A lazy part is a field of type `Lazy<T> = () => Promise<{ readonly default: T }>`. The author writes `() => import("./file.ts")`. The chapters and the thumbnail of a video are lazy parts (#1701).
- `bundleWorkspace` uses esbuild with `splitting: true`. The bundler puts each `import()` in a file of its own. The entry holds the titles, the themes and the thunks.
- A module that does not build (a syntax error, a missing import) becomes a module that throws its error, and `bundleWorkspace` bundles again one time. A lazy part with an error is then an error of that part only. An error in a module that loads with the entry still stops the repository.
- The page lists the videos from the site list, which Node writes in `aula site` and `aula web`. It imports the entry of the bundle of a video and calls `video.thumbnail()` for its card, and the thunks of `chapters` for the video that plays.
- Node is the compiler frontend: every command bundles the repository one time with `bundleWorkspace`, writes the files of the bundle to a scratch folder and imports them, as the page does. `withRepository` is the one entry point of the commands, and a diagnostic names its source file and line through the source map of the bundle. A module that does not build is a module that throws.
- One loader, `resolveChapters`, calls the thunks of a video and checks its chapters. Each entry (a command, the build worker) calls it through a keyed lazy of its scope ([ADR 17](17-lazy-scope.md)), so the chapters of a video load one time, when a step needs them.
- One check, `chapter-static-import`, reads the metafile of esbuild and draws nothing. From the entry file and the file of each thumbnail module, it follows the `import` statements. A chapter module that it reaches stops the build, at the chapter. So a chapter that comes in with an `import` statement, or a thunk that wraps one (`() => Promise.resolve({ default: chapter })`), is an error.

## Rejected options

- **Folder-based repositories** (a folder is a video, `chapters/01-<id>.ts` is a chapter, as the App Router of Next.js). The order, the ids and the drafts move to file names, which TypeScript does not check, and a kit or a test cannot make a video in code.
- **A loader of aula** that finds the output file of each part and writes its path in the site list. The bundler already splits the code: a second loader only repeats it.
