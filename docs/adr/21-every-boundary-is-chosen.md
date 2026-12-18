# ADR 21: Every boundary is one we chose

## Context

Code grows in steps. Each step can leave a boundary, a copy or a layer that has no reason other than the order in which the code was written. A reader cannot tell such an accident from a design. Two copies of one thing can disagree. A boundary with no reason costs a hop, a type mirror or a check on each side.

## Decision

### The rule

aula's structure follows its design, not its history.

- **Each concept has one owner**, in the layer that owns it.
- **Each boundary has a reason that we can state.** This applies to every boundary: Rust and TypeScript, engine and kit, I/O and logic, core and shell, package and package.
- **A boundary or a copy with no reason is an accident.** Move the code to its owner, or delete it.

Fewer concepts, each with one owner, give less to read and nothing to disagree. Then a change is easier and safer, an optimisation has one place to go, and aula is faster and more reliable.

### The rules that apply it

| Rule | An accident looks like |
| --- | --- |
| Logic is in Rust. TypeScript is the web app, userspace (the method, the kits, the `@beff/aula` binding) and a thin Node I/O shell. | Maths or option defaults of `m` in TypeScript, only because they were written there first. |
| Each thing has one copy. | Two resolvers of package exports, one for the bundler and one for the theme. Two values for the memory of a worker. A stub of the method in the CLI. |
| Each thing is in the layer that owns it. | Names of products and tools in the engine lexicon. Objects of one video outside the kit. Pool policy in a shell. |
| A capability is only I/O, made once at the entry ([ADR 19](19-capabilities-are-io.md)). | A built value, such as the engine or the pool, given as a capability or a parameter. |
| A value is checked once. | The same text pass or voice check run in several places. |
| An error that code reacts to is a value. | Control flow by `try` / `catch`. |
| Data is generated, not written by hand. | A palette kept by hand next to `manim-ce.json`. Defaults copied from Rust into TypeScript. |
| Tests are at the top layer. | A unit test of what a fixture, a still or a Playwright test already covers. |
| A doc or an ADR says only what holds today ([ADR 20](20-docs-by-reader.md)). | A superseded ADR. A doc for one reader in the place of another. |
| What is not used is deleted. | Dead code, a dead export, a dead WIT function. |

### An example

An error that the caller reacts to is a value, not a `catch`:

```ts
// An accident: the caller must know that the call can throw.
try {
  config = await readConfig(capabilities, root);
} catch {
  config = undefined;
}

// Chosen: the result says what happened.
const config = await readConfig(capabilities, root); // Config | null
```

## How to apply

- **When you add a boundary, name its reason.** Put the reason in the ADR, the README or the comment that owns it.
- **When you find a boundary, ask for its reason.** If there is none, move the code to its owner or delete it.
- **When you find two copies, keep the one in the owning layer.** Delete the other, and point its callers at the owner.
- **When a boundary needs a mirror (a TypeScript type of a WIT type, a default on each side), generate the mirror or remove the boundary.**

## Consequences

- Changes that move or delete code are normal work. They need no other reason than this ADR.
- No lint rule and no test checks this rule as a whole. The rules in the table have their own checks where they exist (`boundary.test.ts`, `oxlint.config.ts`, `knip.jsonc`).
