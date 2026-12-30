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

## Shared types

- The engine has a WIT file, which is its whole interface. The TypeScript types come from it.
- Other data that Rust and TypeScript share is a Rust type, and so is a constant. `pnpm install` [writes it as TypeScript](../../crates/aula-contract/src/typescript.rs).
