---
"@beff/lonim-cli": minor
---

lonim has seven commands: `check`, `narrate`, `preview`, `render`, `web`, `script` and `timeline`. Each job has one command. Errors make the exit code 1. Warnings do not change it.

The `output` key of the `lonim` config is removed. Work files (the narration, the Lottie files, the chapter videos and the Kokoro model files) go to lonim's user cache folder: `~/Library/Caches/lonim` on macOS, `$XDG_CACHE_HOME/lonim` or `~/.cache/lonim` on Linux. The narration is kept by its spoken text, so a narration of an older text is never used. Results go to the paths that the commands take. Remove `"output"` from `package.json`, and delete the old output folder.

The old commands and flags are removed, with no aliases:

- `build <project>` → `render <project> <file.mp4>`
- `render <project>` → `render <project> <file.mp4>`
- `render --draft` → `preview <project> <folder>` (`preview.mp4`)
- `render --frames` → `preview <project> <folder>` (`stills/`)
- `render <project> <chapter> ...` → `preview <project> <folder> <chapter> ...`
- `validate [--json]` → `check [--json]`
- `check <project> [--json]` → `check <project> [--json]`
- `lint <project> [--json] [<chapter> ...]` → `check <project> [<chapter> ...] [--json]`
- `narrate <project>` → `narrate <project>`; the files go to the cache
- `chapter <project> <chapter>` → `preview <project> <folder> <chapter>`
- `chapter --line N` → `preview <project> <folder> <chapter>:N`
- `chapter --final` → removed; only `render` draws at 15 fps
- `stills <project>`, `sheet <project>` → `preview <project> <folder>`
- `review-pack <project> [<chapter>]` → `preview <project> <folder> [<chapter>]`, with `script` and `timeline` for the text
- `storyboard <project>` → `timeline <project>`
- `timeline <project> <chapter>` → `timeline <project> [<chapter> ...]`
- `status [<project>]` → removed; `check` prints one line for each project with its open moves and its clock
- `E-BUILD-<STEP>` → removed; `render` prints the findings and stops at the check step

`check` runs the text rules and the code of the chapters, with every engine and kit check, and draws no frames. It uses the narration from the cache, or an estimate when there is none. An open move runs as a hold: `check` counts it, and only `render` stops on it. `check --json` prints `diagnostics` and `projects` (`project`, `errors`, `warnings`, `open`, `clock`, `narrationSeconds`) for one project and for all projects.

`preview` writes one folder for each chapter: the video at 5 fps, `moves.md`, `stills/L<line>.png` and the contact sheets. `render` writes `<file.mp4>` and `<file>.srt`.
