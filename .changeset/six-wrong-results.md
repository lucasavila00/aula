---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

These places gave a wrong result:

| Place | Before | Now |
| --- | --- | --- |
| The memory of an export | The help of `aula export`, the MCP tool `export` and the prompts of aula-cloud said 8 GB for 4K, and the last two also for a smaller file. The export checks 7 GB, and only for 4K | The help reads the number of the export. The other texts give no number: the error `not-enough-memory` gives it |
| A key that aula does not know in a font, a rule, the `languages` of a rule or a reading of `narration.lexicon`, for example `weigth: 700` | Ignored. For a reading, the error `lexicon-shape` in `aula.json` | An error at the call that names the key and its place. `lexicon-shape` is deleted |
| A wrong value in the `languages` of a rule | Ignored | The errors of the options of a rule |
| `null` in a theme | An error in a field of a group, and a missing key in other places | A missing key at each depth: `m.mergeTheme` keeps the earlier value. `undefined` too |
| `null` in `~/.config/aula/config.jsonc` | The default, for a setting that can be absent | An error, as in `aula.json`: delete the setting |
| A text in `m.IntegerTable`, `m.DecimalTable`, `m.IntegerMatrix` or `m.DecimalMatrix` | `""` was 0, and `"0x10"` was 16 | An error: write the number, or an object of `m` |
| A backslash in a `say`, for example `C:\\Users` | The error `say-latex`, also with `pronounce` | The error `say-unclear`, and `pronounce` answers it. `say-latex` is deleted |
| A control character in a `say`, for example the tab of `\theta` | No error for the character | An error: write a backslash as two |
| The times in the texts of aula-cloud for an agent | Three forms, two of them with no date or no time zone | `2026-12-18 11:31 UTC` in each text |
| `\\` in the text of `m.Tex` | A backslash in the picture | A line break, as in Manim. `\\$x$` is a line break and a formula |
| `$$…$$` in `m.Tex` | Text with no math | Display math on its own line, as in Manim |
