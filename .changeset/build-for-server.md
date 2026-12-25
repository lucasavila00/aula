---
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

The option `--json-metadata <file>` of `aula build` is now `--for-server <file>`. It does the same: it makes the site for a server, with no HTML pages, and writes the metadata of the videos to the file. A check error goes in the file, and the exit code is 0.
