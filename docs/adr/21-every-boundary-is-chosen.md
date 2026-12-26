# ADR 21: Each boundary has a purpose

Give each concept one owner. A second implementation can disagree with the first, especially when the program saves what the browser plays.

| Owner | Responsibility |
| --- | --- |
| Rust engine | Shared video logic, including layout, animation and timing. Rust gives the models control of [memory allocation](01-allocation-policy.md). |
| Rust [site crate](../../crates/aula-site) | The files of a site and the voices. The runtime gives the commands their functions, as native code (`host.site`). |
| Rust renderer | Turn drawing commands into pixels: native code in the [runtime](../../crates/aula-runtime), and the sampler as WebAssembly in the browser. The sampler also decides what the page loads, speaks and mixes ([`aula-stage`](../../crates/aula-stage)). [`aula-browser-voice`](../../crates/aula-browser-voice) has the voice of the page, in its own component. Each WebAssembly component exposes its interface through WIT. Generate the TypeScript bindings from WIT so callers use the same types. |
| Rust command line | The commands, their options, the help and the argument errors ([`aula-command`](../../crates/aula-command)). The program reads its command line one time, with no JavaScript. The code of a command gets its arguments as data. |
| Rust project | The folder with an `aula.json`: its modules, its types and the names of its files in the messages ([`project.rs`](../../crates/aula-runtime/src/project.rs)). `aula draw` is native code too, and JavaScript runs only the code of the drawing. |
| Rust narration | A text to its speech and its times: the readings of the words, the tokens, the narrator's model, the places of the words and the files of the asset cache. It is native code in the [runtime](../../crates/aula-runtime) (`host.voice`), with the rules of [`aula-narration`](../../crates/aula-narration). JavaScript gives the written text of a video, and gets its narration script with the problems of the text. For the sentences of the script, it gets a speech or a time. The engine reads no word: it has the text as the author wrote it. A page gets the tokens and the length of each one from the build: it has the model, and no G2P. |
| Rust check | The model of a check (each finding on its item, the notes, the times, the pace and the counts), and what `aula check`, `aula timeline` and `aula preview` print of it: [`aula-check`](../../crates/aula-check), native code in the [runtime](../../crates/aula-runtime) (`host.checks`). The WebAssembly engine has no part of it: a page checks no video. |
| Rust asset cache | The download, the check and the place of each hosted file: native code in the [runtime](../../crates/aula-runtime) (`host.hosted`). The native voice gets its models in the same way. JavaScript gets the path of a file. |
| Rust highlighter | The colours of the source code of `m.Code`: native code in the [runtime](../../crates/aula-runtime) (`host.highlight`), so all the isolates of a command share the compiled grammars. `m.Code` gives the coloured lines to the engine, which draws them. |
| Data that is not in a WIT file | A Rust type. `pnpm install` writes it as TypeScript with [`crates/aula-typescript`](../../crates/aula-typescript): [the build and play contract](../../crates/aula-contract), which also has the one reader of `aula.json`, the data of a site, and [the pages of aula-cloud](../../crates/aula-cloud-contract). A constant that both sides use comes from Rust in the same way. |
| Core TypeScript packages | Bind the components, load modules and coordinate work on each platform. |
| Authoring API and kits | Expose the synchronous script API and shared presentation through `@beff/aula` and `m`. Keep domain components and rules in kits. |
| Shells | Connect the CLI and browser to [I/O capabilities](19-capabilities-are-io.md) at the entry point. |

The [boundary test](../../packages/dev-scripts/test/boundary.test.ts) checks import directions. See the [contributor instructions](../../AGENTS.md) for package, test and documentation rules.
