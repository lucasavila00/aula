---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

Six places gave a wrong result:

| Place | Before | Now |
| --- | --- | --- |
| The memory of a 4K export, in `aula export --help`, the MCP tool `export` and the prompts of aula-cloud | 8 GB | 7 GB, the number that the export checks |
| A key that aula does not know in a font or a rule of a theme, for example `weigth: 700` | Ignored | An error that names the key and its place |
| `null` in `~/.config/aula/config.jsonc` and in the config files of the two servers | The default, for a setting that can be absent | An error, as in `aula.json`: delete the setting |
| A text in `m.IntegerTable`, `m.DecimalTable`, `m.IntegerMatrix` or `m.DecimalMatrix` | `""` was 0, and `"0x10"` was 16 | An error: write the number, or an object of `m` |
| A backslash in a `say`, for example `C:\Users` | The error `say-latex`, also with `pronounce` | The error `say-unclear`, and `pronounce` answers it. `say-latex` is deleted |
| The time in the message of a limit of aula-cloud | In two messages `11:30`: no time zone, and up to one minute early | `2026-12-18 11:31 UTC` in each message |
| `\\$x$` in `m.Tex`, a formula directly after a line break | The error of an odd number of `$` signs | A formula |
