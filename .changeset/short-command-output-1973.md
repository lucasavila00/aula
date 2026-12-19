---
"@beff/aula-cli": patch
"@beff/aula-method": patch
"@beff/aula-player": patch
---

Short command output: each finding prints on one line with its place and code, each fix once below the first finding that has it, and a note is a finding with the severity `note`. A clean video prints no line in a repository check, and a clean pass is one line. A video prints at most 5 lines of each code, then one line that names `--json` for the rest. Progress prints as one line that replaces itself only when stderr is a terminal. The pool, download, done and summary lines are gone. `preview` prints one line per chapter folder, `export` prints one result line with the duration and music, a video of one chapter prints no `Pace of the video` line, and a run that is not clean ends with one `next:` line.
