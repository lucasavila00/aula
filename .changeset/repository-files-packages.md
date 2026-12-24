---
"@beff/aula-cli": minor
---

aula checks the file that an import with the name of a package finds. When the file is not in a package or in the folder of `aula.json`, the import is the error `import-outside`. Before, `import video from "a-kit/../../../other/index.ts"` gave a site with no chapters and no error.
