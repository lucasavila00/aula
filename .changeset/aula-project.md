---
"@beff/aula-cli": patch
---

The project operations of the CLI move to a new private package, `@beff/aula-project`, which the CLI bundle inlines: `check`, the timeline, the script, the plans of `preview` and `export`, chapter names and diagnostics. The commands and their output do not change.
