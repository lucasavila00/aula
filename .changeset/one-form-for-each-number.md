---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

The commands, the tools of an agent and the pages of aula-cloud write a count, a length of time, the size of a file and an amount of memory with the same functions, so each kind of number has one form.

| Number | Before | Now |
| --- | --- | --- |
| A length of time | `1m 4s`, `64.0 s`, `1 min 4 s` or `1:04` | `45 s`, `1 min 4 s` or `1 h 2 min 3 s` |
| A count | `1000 files`, `100 000 curves` | `1,000 files`, `100,000 curves` |
| The size of a file | `9.5 MB` or `9.9 MB` for the same file, because 1 MB was 1,000,000 or 1,048,576 bytes | `2 KB`, `1.2 MB` or `84 MB`. 1 MB is 1,000,000 bytes, and the size is rounded up. The limit of a picture (10 MB) and of a clip (50 MB) is a little smaller |
| The size of a site or of the player | `312 kB` | `320 KB` |
| The size of a scene | `1 200 KB` | `1.2 MB` |
| An amount of memory | `8 GB`, `1.26 GB` or `4096 MB` | `8.0 GB`, `1.3 GB` |
| A zero in a tab of the web app | `Drafts` in an organization, `Issues 0` in a project | `Drafts 0`, `Issues 0` |

- A 4K export needs 7.0 GB of memory, and its error says this number. The error said 8 GB.
- `count(number)` and `durationText(seconds, digits)` of `@beff/aula` write these two kinds of number in the message of your own rule.
- `chapter.scene` of a rule has `limit`, the most that a scene can have. An object of `chapter.scene.lines` has `size`, the text of its `bytes`.
