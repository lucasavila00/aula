# aula-engine

Private workspace package: the TypeScript side of aula's engine component (`crates/aula-engine`). It makes the engine client (`engineClient`), runs a chapter on it (stack frames, the host, diagnostics), and has the sampler, the assets, the errors, the text rules of the engine, the lexicon and the voice ids.

[`@beff/aula`](../aula) builds the authoring API on it. This package is not on npm: the published packages inline it.

## The mark

`src/mark.svg` is the one source of aula's mark. The build makes every other form from it. To replace the logo, replace only `mark.svg`.

The `web` entry holds the shared web build code: the Tailwind build of the homepage and the React Compiler plugin that every Vite build of aula's React code calls (ADR 28).
