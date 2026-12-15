---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

`index.ts` is no longer special (#1588): a root is a folder whose `aula.json` names its entry module. A folder with no `aula.json` stops each command with `error[no-aula-json]`, and its hint gives the file to create. The error `not-index` is gone: a wrong default export is `not-entry`. The bundle of `aula web` and `aula site` resolves `./foo` only to `./foo` or `./foo.ts`, as Node does, not to `./foo/index.ts`.
