# aula-engine

## What it is

The bindings of aula's WebAssembly modules in TypeScript: the engine (`crates/aula-engine`), which runs a chapter, and the sampler (`crates/aula-sampler`), which draws a saved scene. It knows the words of a drawing (scene, layer, frame), those of a chapter (paragraph, narration, problem) and those of the page of a video (caption, piece of sound).

It is private: the npm packages have its code or its types in their own files. `pnpm install` builds the modules and their types into `src/generated/`.

## What it refuses

- **A name or a default of the authoring API.** `Circle` looks right here, because the engine makes the circle. It is in `@beff/aula`: the player also uses this package, and must not get that API.
- **A decision about a video.** It is in Rust. A function here only changes the form of a value.
- **The disk, the network and the clock.** The caller gives a function for each one, in the bag of its capabilities.

## What it exports

The main entry:

| Export | Why a binding has it |
| --- | --- |
| `getEngineMemoized`, `getEngine`, `EngineClient` | The engine, loaded one time for a run |
| `stackHost`, `engineCall`, `diagnosticOf`, `runUserCode` and the rest of `run.ts` and `user-code.ts` | The run of the code of a chapter. An error of this code becomes a problem at its line |
| `AulaError`, `Problems`, `fault` | An error with its fix |
| `isObject`, `checkKeys` | The check of an object that a video gives |
| `resolveAsset` | A file that a video imports: a picture, a clip or a font |
| `getTexMemoized`, `texClientOf` | A formula as outlines. MathJax makes them |
| `videoText`, `checkReading` | The text that the narrator reads, and the check of a reading |
| `getSamplerMemoized`, `SceneSampler`, `SamplerModule` | The commands of a frame, from a saved scene. The sound and the files of a saved video come from the same module |
| `captionAt`, `CaptionBlock` | The caption and its word at a time |
| `once`, `memoryStorage`, `Lazy` | A value that is made one time in a run |
| `ORIGIN`, `FRAME_WIDTH`, `OP`, `TRACKS` and the other constants | The constants of the Rust crates |
| The types | Those of the WIT file, and those of the data that `aula-site` and `aula-check` write |

The other entries:

| Entry | Why it is apart |
| --- | --- |
| `./capability` | The network and the clock. Their types need the types of a browser, which a video does not have |
| `./mathjax` | MathJax. Only a program that draws formulas gets it |
| `./parsers`, `./site`, `./lazy` | A page or a build script uses one of them with no engine |
| `./core-module` | How bytes go into a small WebAssembly module and an error comes out. The sampler uses it, and so do the voices of `@beff/aula-voice` |
| `./built-files` | The paths of the files in `src/generated/` that a build or a test of another package reads |
| `./types` | The declarations of this package. `@beff/aula` has a copy of them on npm |
| `./test` | Only for tests: it loads the engine from the disk, and has the layers of a scene (`readScene`), a narration with no voice (`estimateNarration`) and the asset of a file with no loader (`fileAsset`) |

The builds of other packages run two commands of this one, with `pnpm --filter aula-engine <command>`:

| Command | What it does |
| --- | --- |
| `core-module <crate> <file> <type> <folder>` | Builds such a small module from its crate, with the TypeScript types of its exports. `@beff/aula-voice` builds its voices with it |
| `rust-licenses <crate> <target> <file>` | Writes the licenses of the Rust crates in the `aula` program, for a release |

## What it does not do

| Work | Who does it |
| --- | --- |
| Make a shape, an animation or a scene | `crates/aula-mobject`, `crates/aula-stage` and `crates/aula-scene` |
| Load and check a project | `packages/aula-project` and `crates/aula-check` |
| Paint the commands of a frame, and play the sound | `packages/aula-player` and `@beff/aula-voice` |
| The records that a build and a page exchange | `aula-contract` |
