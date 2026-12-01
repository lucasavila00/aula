---
"@beff/aula-cli": patch
---

The chapter runner writes the Lottie file with one `writeFile`, with no temporary file. Its result has only `ok`, `diagnostics` and `frames`. Its options are required. `RunResult` has one definition, in `capabilities.ts`.
