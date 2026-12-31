---
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

A type error (`TS<number>`) stops `aula build` and `aula export`.

**Before:** only `aula check` stopped at a type error. `aula build` and `aula export` gave a warning, and wrote the site or the MP4 file.

**Now:** a type error is an error of `aula build`, with `--prebuilt` too, and of `aula export`. The exit code is 1, and they write no site and no MP4 file. A build in aula-cloud fails too. `aula preview`, `aula timeline`, `aula speak` and `aula draw` continue to give a warning.
