---
"@beff/aula-cli": minor
"@beff/aula-method": minor
"@beff/aula": patch
---

aula keeps no narration on disk.

- `aula narrate` is removed, with no alias. The narration cache folders and `script.json` are removed.
- `aula check`, `aula preview` and `aula timeline` use the estimated clock: word times that aula estimates from the text. `preview.mp4` of `aula preview` has the subtitles and no sound.
- `aula render` checks on the estimated clock, then narrates in the same run, and draws on the narration. It keeps no narration.
- `aula web` narrates on demand. The browser keeps the narrated chapters, keyed by their spoken text.
- The project lock (`.cache/aula/<slug>.lock`) is removed. Only the host-wide heavy lock stays. Work files go to a temporary folder that the command deletes.
- `check` prints no clock: its line is `<project>: N errors, M warnings, T open moves, narration <minutes> min`. `check --json` has no `clock` field, and `timeline` prints no `clock:` line.
- The skill has no narrate step: the steps after the text gate are now 5 (animate) to 9 (watch).

Migration:

- Remove `aula narrate` from scripts and skills. Use `aula check` and `aula preview` on the estimate, `aula web` to listen, and `aula render` for an MP4.
- Delete the old workspace folders in aula's cache folder (`~/Library/Caches/aula/<workspace>-<hash>/` on macOS, `~/.cache/aula/<workspace>-<hash>/` on Linux). Keep `models/`.
- Delete `.cache/aula/*.lock` in each workspace.
- A tool that reads `clock` from `check --json` reads `narrationSeconds` only.
- A project skill that names steps 6 to 10 names steps 5 to 9.
