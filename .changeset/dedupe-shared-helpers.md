---
"@beff/aula": minor
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

The Node and CLI packages keep one copy of each shared helper, in the lowest package all its users import, and the copies that disagreed now act the same (#1269):

- `@beff/aula` exports `tagText`, and `@beff/aula-method`'s `paragraph` uses it: a bad escape or a line break in its text is the core tag error at its line, not a plain error with no mechanism message.
- `aula check` prints the total time of a series with `formatDuration`: 119.6 seconds is `2 min 0 s`, never `1m 60s` (`0.0s` is now `0.0 s`).
- A missing ffmpeg is the same `AulaError` (`ffmpeg is not on the PATH`, hint `install ffmpeg`) from `aula export` and from a render task's ffmpeg: one spawn helper in the CLI, with an optional stdin feeder.
- `aula site` and `aula web` read a package in `node_modules` where the host really loaded it (the nested copy `aula export` uses), and a file named `..x` inside a folder is inside it.
