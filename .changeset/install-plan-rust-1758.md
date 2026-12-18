---
"@beff/aula": patch
"@beff/aula-cli": patch
---

The plan of `aula install` is in the engine: the package manager of the lockfiles, the `tsconfig.json` of a new folder and the links of the skills are read and planned in Rust, through the engine's `files` import. The steps, their texts and the errors stay the same. A file or a folder at the path of a link is still refused and never removed.
