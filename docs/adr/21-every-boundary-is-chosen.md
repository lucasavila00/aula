# ADR 21: Each boundary has a purpose

Give each concept one owner. A second implementation can disagree with the first, especially when the program and the browser run the same video.

| Owner | Responsibility |
| --- | --- |
| Rust engine | Shared video logic, including layout, animation and timing. Rust gives the models control of [memory allocation](01-allocation-policy.md). |
| Rust [site crate](../../crates/aula-site) | The files of a site, the voices and `aula.json`. The engine component has the functions that the page uses. The build host gives the commands the functions that only they use, as native code (`host.site`). |
| Rust renderer | Turn drawing commands into pixels: native code in the [build host](../../crates/aula-build), and the sampler as WebAssembly in the browser. Each WebAssembly component exposes its interface through WIT. Generate the TypeScript bindings from WIT so callers use the same types. |
| Rust voice and G2P models | The narrator's model and the neural G2P: native code in the [build host](../../crates/aula-build) (`host.voice`), and part of the engine component in the browser. The engine always gives the tokens of a sentence and the places of its words. |
| Data that is not in a WIT file | A Rust type. `pnpm install` writes it as TypeScript with [`crates/aula-typescript`](../../crates/aula-typescript): [the build and play contract](../../crates/aula-contract), the data of a site, and [the pages of aula-cloud](../../crates/aula-cloud-contract). A constant that both sides use comes from Rust in the same way. |
| Core TypeScript packages | Bind the components, load modules and coordinate work on each platform. |
| Authoring API and kits | Expose the synchronous script API and shared presentation through `@beff/aula` and `m`. Keep domain components and rules in kits. |
| Shells | Connect the CLI and browser to [I/O capabilities](19-capabilities-are-io.md) at the entry point. |

The [boundary test](../../packages/dev-scripts/test/boundary.test.ts) checks import directions. See the [contributor instructions](../../AGENTS.md) for package, test and documentation rules.
