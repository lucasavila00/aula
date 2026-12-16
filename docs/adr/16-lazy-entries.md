# ADR 16: A root stays module-based; a lazy part is a dynamic `import()` of its definition

## Context

The page of a site loads some parts of a video before the video, or without it. The first such part is the thumbnail (#1642). As a function in `AulaVideo`, it was in the one bundle of all videos: the landing page loaded and ran that bundle to draw one card (#1676). The part must be code that the page can fetch alone.

A first design put the thumbnail in a file that aula finds by its name (`thumbnail.ts`). The owner refused it: a root is module-based (an `aula.json`, an entry module, and what it imports; no folder is scanned), and one part found by its file name is a second shape. The owner asked for one decision for the whole of aula: module-based for all parts, or folder-based for all parts.

## The two designs

**A. Module-based.** As today: the entry module of the root gives `AulaLibrary`, `AulaSeries` or `AulaVideo`, and each lists its parts as values. A lazy part is a field whose value is `() => import("./file.ts")`. The bundler splits the code at each `import()`.

**B. Folder-based** (as the App Router of Next.js). The layout of the root folder is the library. A folder with `series.ts` is a series, a folder with `video.ts` is a video, `chapters/01-<id>.ts` are its chapters and `thumbnail.ts` is its thumbnail. `AulaLibrary`, `AulaSeries`, the `videos` lists and the `chapters` lists go away. aula bundles each file as an entry.

| | A. Module-based | B. Folder-based |
| --- | --- | --- |
| How an agent writes a video | A folder, and one line in `videos`. A chapter is a file and one line in `chapters`. | A folder. A chapter is a file. No list to edit. |
| Order | The place in the list. One line moves a video. | A number in the name. To put a video between two others, the agent renames folders. |
| Ids | A field. The folder name is free. | The folder name, or a field: then the name has two jobs (order and id). |
| Drafts | `draft: true`. | A field in `video.ts`, or a mark in the name. |
| Shared code and kits | A kit can export a video, a series or a list. A test makes a video in code. | A video exists only as a folder of a root. A kit cannot give one. |
| Themes | Values: `m.mergeTheme`, from library to video. | A `theme.ts` at each level: modules again. |
| Type safety | TypeScript checks each list, each import and each default export. | TypeScript checks no file name. aula checks them at run time. |
| Diagnostics | A missing file is an error of TypeScript and of the bundler, at the import. | A missing or misspelled file is silence, or a rule of aula for each name. |
| What loads when | The split is where an `import()` is. aula must check it. | Each file is an entry. The split is automatic. |
| Node and browser | Standard JavaScript: Node, the bundler and the browser run the same `import()`. | aula must scan the folder in Node, in the bundler and for a folder that the browser opens. |
| Work | The bundler writes chunks; one field changes. | New root discovery, CLI, docs, skill, METHOD and every video. |

## Decision

**A. aula stays module-based, for all parts.**

- In aula, a video is a value. Its order, its series, its theme and its draft state are data that TypeScript checks, and that a kit or a test can make. B moves the order and the ids to file names, and still needs a module at each level for the title and the theme. It is not simpler: it is a second language next to the modules.
- B gives one thing that A does not: a split that the author cannot break. A gets the same guarantee from two checks of the build (below), with no parse of the author's code.
- A is standard JavaScript. aula adds no loader, no scan and no rule for names.

**The rule for a lazy part.**

- **The field.** A lazy part is a field of type `Lazy<T> = () => Promise<{ readonly default: T }>`. The author writes `() => import("./file.ts")`. The module has the definition as its default export (`AulaThumbnail(...)`).
- **The bundler.** `bundleWorkspace` uses esbuild with `splitting: true`. Its output is a set of ES modules: the entry, one module for each `import()`, and the chunks of the code that they share. `aula site` writes these files, `aula web` serves them, and Node runs them.
- **The name of the entry.** Node runs the bundle and calls the thunk of each video. A module namespace is one object for each module. So the output file whose namespace is that same object is the entry of the part. Node writes its path in the site bundle, with the data that the part needs (for the thumbnail, the theme and the language of the video: `thumbnails`, by the id of the video). The page imports that file. It does not load the main bundle to get the thunk.
- **Check 1: the value is an import.** If the thunk gives an object that is not the namespace of an output file of an `import()`, the build fails (`thumbnail-not-import`). This refuses `() => Promise.resolve({ default: x })` and a wrapper of a static `import * as`.
- **Check 2: the entry stays small.** aula follows the static imports of the entry file in the metafile. If they reach the video module or a chapter of the video, the build fails (`thumbnail-imports-video`).
- **A static import of the same module is permitted.** With splitting, the module then goes to a chunk of its own. The entry still loads without the chapters.
- **Later parts** (the chapters, an article) use the same field type and the same two checks.

## Rejected options

- **B, folder-based**, for the reasons above.
- **A file name for the thumbnail only.** One part by file name in a module-based root is a second shape.
- **A path: `thumbnail: "./thumbnail.ts"`, `new URL(...)` or `import.meta.resolve`.** TypeScript checks nothing of a string. aula must find the module that the path is relative to, or change the author's code.
- **One bundle with no chunks, and a second build for each part.** Node then cannot tell which file a thunk points to: an inlined `import()` has no file.
- **A check of the source text** (the field must be a literal `() => import(...)`). It needs a parser of the author's code. The two checks above give the same result from what the bundler reports.

## Consequences

- A bundle is many files. The code and the tests that take one `code` and one `map` change.
- The code that an entry and the chapters share (a kit, `parts.ts`) is in a shared chunk. The page loads it one time, and the two use one module state.
- `aula check` of whole videos also bundles the root one time, to run the two checks. `aula check <chapter>` does not. So the modules of a root that `aula check` checks whole are in its folder, as for `aula site`.
- Node also runs a thunk alone: `aula check <chapter>`, `aula preview <out> thumbnail` and `aula export` call it and draw the module that it gives. A test that makes a video in code can give `() => Promise.resolve({ default: AulaThumbnail(...) })`; a video that a test bundles gives `() => import(...)` of a test module.
- Do not add a part that aula finds by its file name without a new ADR that changes the whole root.
