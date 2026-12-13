---
"@beff/aula-cli": minor
---

`aula check` takes `--video <id>` (#1426): `aula check <folder> [<chapter> ...] [--video <id>] [--json] [--include-drafts]`. With `--video`, it checks only that video, loaded from the series module the folder gives, so the `base` and `warningsAreErrors` of the series apply, and chapters are allowed with it. With no `--video`, a series is still checked every video with no chapters, and chapter names stop with an error that lists the video ids and says to give `--video <id>`, as `aula timeline` does. On a folder of one video, `--video` must name that video.
