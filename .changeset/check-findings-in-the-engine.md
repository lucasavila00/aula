---
"@beff/aula-cli": patch
"@beff/aula": patch
---

The engine joins and counts the findings of a check, and writes the last diagnostics that TypeScript wrote: `cue-no-spoken`, `show-open-move`, `asset-kind`, `asset-missing`, `chapter-static-import` and the status lines of `aula export`. `aula export` checks the video once, with each open move an error, so its count line counts the open moves as errors. `aula web` prints a failed request as a diagnostic, as the other commands print an error.
