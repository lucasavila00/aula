# aula-engine

<!-- cargo-rdme start -->

## What it is

The aula engine as one WebAssembly component: the API of a drawing library, with the names of Manim. The code of a chapter
calls it, through the TypeScript of `packages/aula-engine` and `@beff/aula`. It knows the words of a drawing (mobject,
animation, scene) and those of a chapter (paragraph, say, show, narration).

It is one crate because it is a WebAssembly module of its own. The code of a chapter can come from other people: a crash, or
too much memory, stays in the module.

## What it refuses

- **A function that another one gives.** The left edge of an object looks right here, but it is `critical` with the
  direction `[-1, 0]`. Only the authoring API has a name for each edge.
- **A default of the authoring API that needs a rule of Rust.** An `option` is absent for the default of Manim. Each other
  argument is required and checked.
- **A step of a command.** The timeline of a whole video looks right here, because it is made of the chapters. The `aula`
  program makes it with the same Rust crates, in native code.

It opens no file and has no clock: the bytes of a picture and of a font, and the times of the speech, are arguments.

## What it exports

The crate has no Rust API. Its interface is `wit/engine.wit`, and the TypeScript types come from that file.

| Part of the interface | Why a drawing library has it |
| --- | --- |
| `mobject-handle`, `animation-handle`, `tracker-handle` | An object, an animation and a value that changes, each shared with the engine |
| The functions that make a shape, a text, a formula, a graph or a table | The classes of Manim |
| The functions that make an animation | The animations of Manim |
| The functions on points, curves and colours | The helper functions of Manim |
| `chapter-handle`, `finished-chapter` | The run of one chapter: its text, its moves on the clock of the narration, its problems, its timeline and its scene file |
| `slide-layout` | The text of the slides of a chapter in lines, at one size |
| `title-lines` | The title of a chapter card in one or two lines |
| `check-file` | The error of a file that a chapter gives to a picture, a clip or a font |
| `thrown-diagnostic`, `stack-frames` | An error that the code of a chapter throws, as a problem at its line |
| `ends-sentence`, `matches-glob` | Two questions of the rules of a project |
| `count-text`, `duration-text`, `memory-text` | A number in the message of a rule or of an error of TypeScript, in the one form of aula-diagnostic |
| `read-scene`, `estimate-narration` | Only for the tests of the TypeScript packages |
| `host` | What the engine calls in JavaScript: a function of the chapter by its number, and the message of a panic |

The program `constants` prints the constants that TypeScript has too. `pnpm install` runs it.

## What it does not do

| Work | Who does it |
| --- | --- |
| The shapes, the text and the animations | `aula-mobject` |
| Run a chapter on the clock of its narration | `aula-stage` |
| The form of the scene file | `aula-scene` |
| The times and the captions of a whole video | `aula-timing` and `aula-caption`, which the `aula` program calls |
| The names and the defaults that an author sees | `@beff/aula` |
| Draw a saved scene in a page | `aula-sampler` |

<!-- cargo-rdme end -->
