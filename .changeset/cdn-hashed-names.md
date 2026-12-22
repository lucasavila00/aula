---
"@beff/aula-cli": patch
"@beff/aula-cloud": patch
"@beff/aula-method": patch
---

The name of each file of aula's CDN has a hash of its content: `<name>-<hash>.<ext>`, for example `aula-voice-<hash>.avw`. The files below `aula-cdn/` of a site have the same names. aula checks the full SHA-256 of each download.
