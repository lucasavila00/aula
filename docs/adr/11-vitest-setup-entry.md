# ADR 11: Kit tests load the engine with the setup module `@beff/aula/vitest`

## Context

The chapters of a video and the files of a kit import `@beff/aula`. When the `aula` command runs them, it gives them its own copy of the package, and it loads the engine first. The engine is the WebAssembly code that makes and draws the shapes. So in a video, nobody loads anything.

The code of the installed package runs in one place only: the tests that a kit writes for its own components, with Vitest. There, no command loads the engine. A test makes a shape with a constructor (`m.Rectangle`, `m.MathTex`), and a constructor is sync. The load of the engine is async, and so is the load of MathJax, the library that draws formulas. Thus something must do the two loads before the first test.

How a kit does this changed three times. #650 added the entry `@beff/aula/vitest` and a public function `loadEngine`. #1566 removed the entry, because #1531 permitted only two entries for each package, `.` and `./node`: each kit then wrote a setup file that called `loadEngine`. #1598 added the entry again and removed `loadEngine`, after formulas failed in kit tests (#1592).

## Decision

The owner decided this in #1598. A kit adds one line to its Vitest config, and its tests call no load function:

```ts
test: { setupFiles: ["@beff/aula/vitest"] }
```

Vitest imports this module before each test file, and the import loads the engine and MathJax. `@beff/aula` exports no load function. It has three entries: `.`, `./node` and `./vitest`. Only Vitest is supported: another test runner gets its own entry when a kit needs one.

## Rejected options

- **A public `loadEngine()`.** Each kit must then know the step and write the same setup file. With MathJax there are two things to load.
- **The plugin `aulaFiles()` adds the setup.** A kit's config already has this plugin, for imported files. But then the config does not show the load, and the plugin does two different things.
- **Load MathJax at the first formula.** This is not possible: the constructor is sync and the load is async.
- **Import MathJax always.** It adds 2.3 MB to each import of the package, and to each visit of the web player (#626).
- **A single entry.** The entry `.` would then wait for the load at its import. The web player imports it in workers, and a worker that waits at its imports loses its first message (#384).

## Consequences

- Each test file of a kit takes about 100 ms more, also in a kit with no formula.
- The repository has a test that permits no entry to wait at its import (`boundary.test.ts`). It has one exception: this entry.
- Do not add a public load function or remove this entry without a new ADR.
