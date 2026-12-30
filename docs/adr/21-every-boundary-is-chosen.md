# ADR 21: Each concept has one owner

The build saves what the browser plays. A second copy of a rule can disagree with the first one.

## Rust has the logic

- The logic of a video is in Rust: the layout, the animation, the times, the speech, the sound, the checks and the files of a site.
- The commands are native code. **JavaScript runs only the code of a project**, on the authoring API: its videos, its theme and its rules.
- The TypeScript core packages only bind the engine. The shells only connect I/O.

## The engine stays WebAssembly

The code of a video can come from other people. WebAssembly is the safety layer around the engine that this code calls: a crash, or too much memory, stays in it.

aula's own work on data has no such layer. The voice, the drawing and the colours of `m.Code` are native code in a command.

## A page

- A page has small WebAssembly modules for the drawing and for the voice. It has no engine.
- A page checks no video. It does not decide how a word sounds: the build gives it the sounds and their lengths.

## When code is its own crate or package

One of these must be true:

1. It is a program, a WebAssembly module, a bundle or a published package.
2. Two programs or modules need it, and one of them must not get the rest. For example, a page must not get a second model, and the frontend server of aula-cloud must not get a voice model.
3. `pnpm install` runs it to write TypeScript types, and its other home would build V8.
4. It has about 2,000 lines or more, and in one crate with its neighbour a small change would compile all of both again.

If none is true, it is a module (a file or a folder). "It has another job" is a reason for a module, not for a crate.

[`separate.ts`](../../packages/dev-scripts/separate.ts) has the reason of each crate and each package, and why the boundary is at that place. CI fails for one with no reason there.

## What a crate exports

A crate exports only what its README can explain. The README starts with two texts, from the crate doc in `src/lib.rs`:

| Text | What it says |
| --- | --- |
| `# What it does` | What the crate does, for a person who does not know it |
| `# Why it has this API` | Who uses each part of the API, and why this user cannot do its work without it |

"Another crate uses it" is not a reason. When nobody can explain an export, the design is wrong: correct the API, not the text.

A program with no library has the same two texts. The second one is about its commands or its HTTP paths.

`pnpm api-surface <crate>` writes all that a crate exports to one Markdown file.

## Shared types

- The engine has a WIT file, which is its whole interface. The TypeScript types come from it.
- Other data that Rust and TypeScript share is a Rust type, and so is a constant. `pnpm install` [writes it as TypeScript](../../crates/aula-contract/src/typescript.rs).
