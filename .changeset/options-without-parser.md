---
"@beff/lonim": minor
"@beff/lonim-cli": minor
---

`m.options(name, given, defaults)` takes no parser. The defaults describe the options: an unknown key, a value of another type than its default (number, string, boolean, array, plain object) and a number that is NaN or Infinity are `E-KIT-OPTION`. A default of `null` or `undefined` accepts any value. `m.Plain` is removed, and `@beff/lonim` no longer depends on `@beff/client`.

To change your kit, run the codemod from a lonim checkout, then your formatter:

```bash
node scripts/codemods/options-without-parser.ts <folder> ...
```

It removes the fourth argument of each `m.options` call and changes `m.Plain<X>` to `X`. Then do these steps by hand:

1. Change each `FiniteNumber` (or other Beff number format) in your options interfaces to `number`.
2. Remove the imports of your parsers module (`Parsers`, `FiniteNumber`).
3. Delete the kit's `parsers.ts`, `beff.json` and `generated/` folder, and `generated/` in its `.gitignore`.
4. In the kit's `package.json`, remove the `prepare` and `build:parsers` scripts that run `beff`, and the `@beff/client` and `@beff/cli` dependencies if nothing else uses them.
