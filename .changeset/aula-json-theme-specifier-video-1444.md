---
"@beff/aula-video": minor
---

`aula.json` takes its `theme` from a package (#1444): a `theme` value that does not start with `./` or `../` is a package specifier, resolved like an import from the folder of `aula.json` (the `exports` field included), as `{ "entry": "./index.ts", "theme": "my-kit/theme" }`, where the kit exposes its theme as the default export of that subpath. Several roots can then share one kit's theme with no forwarding `theme.ts` in each. A value that starts with `./` or `../` stays a relative path, and `entry` stays a relative path. The bundle of `aula web`/`aula site` imports the same specifier from the declared root, so both paths load the same module. A specifier that does not resolve, or whose default export is not a theme part, is a `bad-entry` error naming the specifier.
