# ADR 11: Kit tests load the engine with the setup module `@beff/aula/vitest`

## Context

The installed `@beff/aula` runs in one place only: the Vitest of a kit. The `aula` command bundles its own engine, maps `import "@beff/aula"` of a chapter to that bundle, and loads the engine and MathJax itself. For all other uses, the package gives only the types.

Mobject constructors (`m.Rectangle`, `m.MathTex`) are sync. The engine is WebAssembly and MathJax is a large JavaScript chunk: the two load async. So something must await the load before the first test, and a constructor cannot do it.

This API changed three times:

1. #650 added the entry `@beff/aula/vitest` and a public `loadEngine`.
2. #1566 removed the entry for the rule "one entry, plus `./node`" of #1531. The setup file of each kit called `await loadEngine()`.
3. #1598 added the entry again and removed the public `loadEngine`. Formulas failed in kit tests (#1592), and the fix would have given the user a second thing to load.

## Decision

The owner decided this in #1598.

- The Vitest config of a kit lists `setupFiles: ["@beff/aula/vitest"]`. The import of that module loads the engine and MathJax.
- A user calls no load function. `@beff/aula` exports none: `loadEngine` is not public.
- `@beff/aula` has three entries: `.`, `./node` and `./vitest`. This replaces "one entry, plus `./node`" for this package only.
- Only Vitest is supported. Another test runner gets its own entry when a kit needs it.

## Rejected options

- **A public `loadEngine()`.** It is a step that the user must know and must call before the first Mobject. Its only caller was the setup file of a kit, so each kit wrote the same file. With MathJax, it becomes two calls, or one name that loads two things.
- **`aulaFiles()` adds the setup.** The plugin has one function: an imported file is an `Asset`. A load in it is hidden from the config, and this repository uses the plugin with a different setup file.
- **Load MathJax at the first `MathTex`.** #1592 proposed this. It is not possible: the constructor is sync and a dynamic `import()` is async.
- **A static import of MathJax.** It puts 2.3 MB on each import of the package and on each visit of the web player (#626). MathJax stays a chunk that only the setup module imports.
- **A single entry.** The load is a top-level await. The entry `.` must not have one: a module worker that awaits at its imports loses its first message (#384). So the await needs an entry of its own.

## Consequences

- Each test file of a kit pays about 100 ms for the load, also in a kit with no formula. One setup line for all kits is better than a second line for formulas.
- `boundary.test.ts` has one exception to "no top-level await in an entry of a core package": `packages/aula/src/vitest.ts`. No worker imports it.
- `consumer-pack-check.ts` runs a test with the config of [Kit tests](../agents/kits.md#tests) on the packed package, and fails if `@beff/aula` exports a name that starts with `load`.
- Do not add a public load function, and do not remove this entry, without a new ADR.
