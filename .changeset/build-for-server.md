---
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

The option `--json-metadata <file>` of `aula build` is now `--for-server`. With it, `aula build <out>` writes no website: it writes only `<out>/aula-build.json`, what a server needs to know of the videos. A check error goes in the file, and the exit code is 0.
