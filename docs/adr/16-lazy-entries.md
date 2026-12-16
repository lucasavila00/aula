# ADR 16: A root stays module-based; a lazy part is a dynamic `import()`

## Context

The page of a site draws the card of each video before the viewer plays one (#1642, #1676). It must not load the code of every chapter to do it.

## Decision

- aula is module-based: an `aula.json`, an entry module and what it imports. No folder is scanned, and no file is found by its name.
- A lazy part is a field of type `Lazy<T> = () => Promise<{ readonly default: T }>`. The author writes `() => import("./file.ts")`. The chapters and the thumbnail of a video are lazy parts (#1701).
- `bundleWorkspace` uses esbuild with `splitting: true`. The bundler puts each `import()` in a file of its own. The entry holds the titles, the themes and the thunks.
- The page imports the entry and calls the thunk: `video.thumbnail()` for a card, the thunks of `chapters` for the video that plays.
- One check, `chapter-static-import`, reads the metafile. From the entry file and the file of each thumbnail module, it follows the `import` statements. A chapter module that it reaches stops the build, at the chapter. So a chapter that comes in with an `import` statement, or a thunk that wraps one (`() => Promise.resolve({ default: chapter })`), is an error.

## Rejected options

- **Folder-based roots** (a folder is a video, `chapters/01-<id>.ts` is a chapter, as the App Router of Next.js). The order, the ids and the drafts move to file names, which TypeScript does not check, and a kit or a test cannot make a video in code.
- **A loader of aula** that finds the output file of each part and writes its path in the site bundle. The bundler already splits the code: a second loader only repeats it.
