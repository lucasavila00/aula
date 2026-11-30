---
"@beff/lonim": minor
"@beff/lonim-cli": minor
---

`m.options`, `m.Plain` and the error `E-KIT-OPTION` are removed. TypeScript checks the options of a component where the chapter calls it. A component types its options argument as `Partial<Options>` and merges it with `{ ...DEFAULTS, ...given }`. `@beff/lonim` no longer depends on `@beff/client`.

To change your kit:

1. Change each `m.options(name, given, defaults, parser)` to `{ ...defaults, ...given }`, and each `m.Plain<X>` to `X`.
2. Change each `FiniteNumber` (or other Beff number format) in your options interfaces to `number`.
3. Remove the imports of your parsers module (`Parsers`, `FiniteNumber`).
4. Delete the kit's `parsers.ts`, `beff.json` and `generated/` folder, and `generated/` in its `.gitignore`.
5. In the kit's `package.json`, remove the `prepare` and `build:parsers` scripts that run `beff`, and the `@beff/client` and `@beff/cli` dependencies if nothing else uses them.
6. Remove tests that expect `E-KIT-OPTION`.
