---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

A person reads each kind of number in one form, in the commands, in the tools of an agent and on the pages of aula-cloud.

| Number | Before | Now |
| --- | --- | --- |
| A length of time | `1m 4s`, `64.0 s` or `1 min 4 s` | `45 s`, `1 min 4 s` or `1 h 2 min 3 s` |
| A count | `1000 files`, `100 000 curves` | `1,000 files`, `100,000 curves` |
| The size of a file | `9.5 MB` or `9.9 MB` for the same file, because 1 MB was 1,000,000 or 1,048,576 bytes | `2 KB`, `1.2 MB` or `84 MB`. 1 MB is 1,000,000 bytes, and the size is rounded up. The limit of a picture (10 MB) and of a clip (50 MB) is a little smaller |
| The size of a scene | `1 200 KB` | `1.2 MB` |
| A measured amount of memory | `8 GB`, `1.26 GB` or `4096 MB` | `8.0 GB`, `1.3 GB` |
| A zero in a tab of the web app | `Issues 0` | `Issues` |

An object of `chapter.scene.lines` of a rule also has `size`, the text of its `bytes`.
