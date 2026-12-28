---
"@beff/aula-cli": minor
"@beff/aula-method": patch
---

Four fixed limits of aula-cloud are settings in `limits` of `aula-cloud.jsonc`.

**Before:** these numbers were in the code: 8 sentences at the same time for each build, 7 days for an MP4 file, 500 MB of clips and pictures for a project, and 50 MB for a file in a push.

**Now:** `speechRequestsAtOnce`, `downloadDays`, `maxProjectMediaMegabytes` and `maxFileMegabytes` are required: a server does not start without them. `speechRequestsAtOnce` is for the whole install, and the next sentence waits for its turn. A computer has the same setting for `--speech-server` in `~/.config/aula/config.jsonc`, with the built-in value 8.
