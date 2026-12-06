---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

Drop the jco `"use components"` line from the generated engine glue. The line is only for browser telemetry and has no effect at run time. Bundlers no longer print a warning about that line when they build `@beff/aula`.
