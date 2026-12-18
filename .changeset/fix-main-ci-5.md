---
"@beff/aula": patch
---

Fix the package build after the generated colour palette added a declaration folder: the
build is idempotent and rewrites the palette declaration's engine import to the packaged
declarations. No API or behavior changes.
