# ADR 16: A repository stays module-based; a lazy part is a dynamic `import()`

## Context

The page of a site draws the card of each video before the viewer plays one. It must not load the code of every chapter to do it.

## Decision

- aula is module-based: an `aula.json`, an entry module and what it imports. No folder is scanned, and no file is found by its name.
- A lazy part is a field of type `Lazy<T> = () => Promise<{ readonly default: T }>`. The author writes `() => import("./file.ts")`. The chapters and the thumbnail of a video are lazy parts.
- `bundleRepository` calls the native code of the `aula` program, which uses Rolldown ([bundle.rs](../../crates/aula-build/src/bundle.rs)). The bundler puts each `import()` in a file of its own, and the code that two of them share in another file. The entry holds the titles, the themes and the thunks.
- A module that does not build (a syntax error, a missing import) becomes a module that throws its error, and `bundleRepository` bundles again one time. A lazy part with an error is then an error of that part only. An error in a module that loads with the entry still stops the repository.
- The page lists the videos from the site list, which `aula build` writes. It imports the entry of the bundle of a video and calls `video.thumbnail()` for its card, and the thunks of `chapters` for the video that plays.
- A command that loads a repository bundles it once with `bundleRepository` and imports the files of the bundle, as the page does. [withRepository](../../packages/aula-cli/src/repository-load.ts) shares the bundle for the run. Its source map gives the file and line for diagnostics.
- One loader, `resolveChapters`, calls the thunks of a video and checks its chapters. An entry that can ask for the chapters of a video more than one time calls it through a keyed lazy of its scope ([ADR 17](17-lazy-scope.md)), so they load one time, when a step needs them.
- One check, `chapter-static-import`, reads the graph of the bundle and draws nothing. From the entry file and the file of each thumbnail module, it follows the `import` statements. A chapter module that it reaches stops the build, at the chapter. So a chapter that comes in with an `import` statement, or a thunk that wraps one (`() => Promise.resolve({ default: chapter })`), is an error.

The entry keeps order and ids in code that TypeScript can check. A kit or test can create a video in code. The same dynamic imports tell the bundler where to split and the player how to load a part.
