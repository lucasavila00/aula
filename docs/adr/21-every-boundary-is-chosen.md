# ADR 21: Every boundary is one we chose

## Context

Code grows in steps. Each step can leave a boundary, a copy or a layer that has no reason other than the order in which the code was written. A reader cannot tell such an accident from a design. Two copies of one thing can disagree. A boundary with no reason costs a hop, a type mirror or a check on each side.

## Decision

### The rule

Every boundary is one that we chose. aula's structure follows its design, not its history.

A reason says what the boundary gives today. "It was written there first" is history, not a reason.

- **Each concept has one owner**, in the layer that owns it.
- **Each boundary has a reason that we can state.** This applies to every boundary: Rust and TypeScript, engine and kit, I/O and logic, core and shell, package and package.
- **A boundary or a copy with no reason is an accident.** Move the code to its owner, or delete it.

Fewer concepts, each with one owner, give less to read and nothing to disagree. Then a change is easier and safer, an optimisation has one place to go, and aula is faster and more reliable.

### Why Rust and TypeScript

TypeScript is in aula for two reasons only: a video is a script, and the player runs in the browser. So TypeScript keeps the video API (`@beff/aula`, `m`) as a binding of the engine, the web app, userspace (the method, the kits) and the thin Node I/O shell.

All other logic is in Rust: animation keyframes, timing, layout maths. Rust lets us control memory with allocators (the `Arena` of `aula-kernels`, [ADR 01](01-allocation-policy.md)) and load prebuilt data zero-copy (the tables that `build.rs` of `aula-voice-g2p` makes). The hot code is fast and still readable.

aula ships one wasm engine: one WebAssembly component of the WIT world, loaded through the glue that jco generates (`packages/aula-engine/src/load.ts`). Node and the browser both run it, so the logic has one source of truth.

The Node-only code is a compiler frontend. It watches the files for changes and bundles the video and the site with esbuild. All other Node code is plain I/O. The browser needs no frontend: it loads the finished `.js` bundle and the same wasm engine.

### Tools we use as they are

aula uses some tools as they ship: esbuild (`esbuild-wasm`) bundles the code, and Phonon (`phonon-tts`) runs as its own prebuilt wasm. We do not compile them into the engine. That would add build time and code to keep, and give nothing. Practicality is a reason that we can state.

These tools are not requirements. No API, data format or design depends on esbuild or Phonon. Each one can be replaced.

### The rules that apply it

| Rule | An accident looks like |
| --- | --- |
| Logic is in Rust. TypeScript keeps only what [Why Rust and TypeScript](#why-rust-and-typescript) gives it. | A default or a computation of `m` in TypeScript, only because it was written there first. |
| Each thing has one copy: one implementation, one value, one check. | Two resolvers of one format. One constant with two values. The same check written in two places. |
| Each thing is in the layer that owns it. | A domain name in the engine. Objects of one video outside its kit. Policy in a shell. |
| A capability is only I/O, made once at the entry ([ADR 19](19-capabilities-are-io.md)). | A built value, such as the engine or the pool, given as a parameter. The engine comes from the bag. Only the sync authoring API of `@beff/aula` reads it from a global ([ADR 18](18-local-video-run.md)). |
| An error that code reacts to is a value. | Control flow by `try` / `catch`. |
| A copy across a boundary is generated, not written by hand. | A TypeScript type of a WIT type. Defaults copied from Rust into TypeScript. A palette kept by hand next to `manim-ce.json`. |
| A test is at the highest layer that shows the behaviour. | A unit test of what a fixture, a still or a Playwright test already covers. |
| A doc or an ADR says only what holds today ([ADR 20](20-docs-by-reader.md)). | A superseded ADR. A doc for one reader in the place of another. |
| What is not used is deleted. | Dead code, a dead export, a dead WIT function. |

### An example

The engine owns the WIT type `caption-block` (`crates/aula-engine/wit/engine.wit`). The build generates its TypeScript type with jco.

```ts
// An accident: a TypeScript copy of the WIT type. It drifts when the WIT changes.
interface CaptionBlock {
  start: number;
  end: number;
  lines: string[];
}

// Chosen: import the generated type. The WIT is the one copy.
import type { CaptionBlock } from "./generated/interfaces/aula-engine-engine.js";
```

## How to apply

- **When you add a boundary, name its reason.** Put the reason in the ADR, the README or the comment that owns it.
- **When you find a boundary, ask for its reason.** If there is none, move the code to its owner or delete it.
- **When you find two copies, keep the one in the owning layer.** Delete the other, and point its callers at the owner.
- **When a boundary needs a mirror (a TypeScript type of a WIT type, a default on each side), generate the mirror or remove the boundary.**

## Consequences

- A change that moves or deletes an accident is normal work. Its description names the owner, or says that no reason was found. It needs no feature and no bug to justify it.
- A boundary with a reason stays, even when it costs. If the reason is true but not written, write it; do not delete the boundary.
- A tool checks a rule of the table where it can: `boundary.test.ts`, `oxlint.config.ts`, `knip.jsonc`, `cargo shear` and rustc's `dead_code`.
