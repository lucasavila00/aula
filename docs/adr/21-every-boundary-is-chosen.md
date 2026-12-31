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

## The three kinds of code

Each crate and each package has one kind. The kind says what it can import.

| Kind | What it has | What it can import |
| --- | --- | --- |
| **Library** | No word of aula or of aula-cloud: a web framework, a build system, a design system. It can open files and connections. | Libraries |
| **Logic** | The data and the decisions of aula or of aula-cloud. Its own code opens nothing outside the process: it gets values and gives values. | Libraries and logic |
| **App** | Code of aula or of aula-cloud that opens the outside: a program, or a part that programs share, for example the database of aula-cloud. | All |

Two questions find the kind. Each answer is a list from the code.

1. **Which names, numbers and texts are in it only because aula or aula-cloud exists?** With none, it is a library.
2. **What does its own code open outside the process?** A file, a connection, a database, the clock, a screen or another program. A thing that the caller gives does not count. With none, it is logic. With one or more, it is an app.

Four rules go with the kinds:

- aula imports nothing of aula-cloud. For aula-cloud, the code of aula is a library.
- The kind is of the code that another crate can import. Nobody imports an entry file (`main.rs`, `src/bin/`, `build.rs`, the entry of a page). Outside an app, only an entry file opens the outside.
- The tests of a crate have its kind. A test that starts an app is in that app. The stories and the tools are apps.
- A crate has one kind. A part of another kind that is a whole thing with a known name is its own crate.

A decision that two programs make is a function of the logic, on plain values. A decision of one program stays in that program.

[`separate.ts`](../../packages/dev-scripts/separate.ts) has the kind of each crate and package. CI refuses an import that the kind does not permit: the code then moves. CI does not see a number or a text of the product in a library. Only question 1 finds it.

## When code is its own crate or package

One of these must be true:

1. It is a program, a WebAssembly module, a bundle or a published package.
2. Two programs or modules need it, and one of them must not get the rest. For example, a page must not get a second model, and the frontend server of aula-cloud must not get a voice model.
3. `pnpm install` runs it to write TypeScript types, and its other home would build V8.
4. It has about 2,000 lines or more, and in one crate with its neighbour a small change would compile all of both again.
5. It has another kind than the code that uses it, and it is a whole thing with a name that a stranger knows, for example a web framework. A helper of some lines stays a module.

If none is true, it is a module (a file or a folder). "It has another job" is a reason for a module, not for a crate, when the two jobs have the same kind.

`separate.ts` has the reason of each crate and each package, and why the boundary is at that place. CI fails for one with no reason there. The crates of `repolice-crates/` are not in it: they are no part of aula or of aula-cloud.

## What a crate exports

A crate exports only what its README can explain. The README answers four questions, from the role of the crate and not from its users. For a crate, the text is the crate doc in `src/lib.rs`. The rule that a reviewer checks is [`repolice/rules/the-role-decides.md`](../../repolice/rules/the-role-decides.md).

| Part | The questions |
| --- | --- |
| `# What it is` | What kind of thing is it, in one sentence with a name that a stranger knows? Which words does it know: only general ones, those of a video, or those of aula-cloud? |
| `# What it refuses` | Which rule says no to a new type? Which type looks right here, and the rule refuses it? Which words must the API never have? |
| `# What it exports` | What is each concept of the API, and why does a thing of this kind have it? Which well-known library has the same? A new export needs a caller that exists today. |
| `# What it does not do` | Which work looks near, but is in another crate, and in which one? Which fact does a neighbour also have, and who is its one owner? |

"Another crate uses it" is not a reason. When an export does not fit, the design is wrong: correct the API, not the text.

For a program, `# What it exports` has its commands, its paths or its calls, and who calls each one.

`pnpm api-surface <crate>` writes all that a crate exports to one Markdown file.

## Shared types

- The engine has a WIT file, which is its whole interface. The TypeScript types come from it.
- Other data that Rust and TypeScript share is a Rust type, and so is a constant. `pnpm install` [writes it as TypeScript](../../crates/aula-contract/src/typescript.rs).
