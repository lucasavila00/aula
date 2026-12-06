---
"@beff/aula-cli": patch
---

`aula web` / `aula site` discover projects by the project-module contract: an `index.ts` with a default export (`export default defineProject(...)`). Kits and other named-export packages are not listed. Opening a folder whose root `index.ts` has no default export yields a clear `not-a-project` diagnostic (#656).
