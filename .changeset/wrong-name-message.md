---
"@beff/aula-cli": patch
---

A wrong command line prints only its message and a hint, with no source line and no frames of aula's code. This applies to an unknown project or chapter name in every command, a missing project, a wrong number of arguments, an unknown command or option, a `title:<line>` preview, the title card in `timeline` and a `render` path that does not end in `.mp4`. `aula preview` now reports `title:<line>` before it narrates.
