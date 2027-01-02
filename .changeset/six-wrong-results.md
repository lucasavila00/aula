---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

These places gave a wrong result:

| Place | Before | Now |
| --- | --- | --- |
| The memory of an export | The help of `aula export` and the MCP tool `export` said 8 GB for 4K, and the web prompts said 7 GB and then a setting of 8. The export checks 7 GB, and only for 4K | The help reads the number of the export. The other texts give no number: the error `not-enough-memory` gives it |
| Where to make the MP4 file of a video on aula-cloud | The MCP tool `export`, the web prompts and `METHOD.md` each had a rule, and only `METHOD.md` had 1440p and an SRT file | The text of the tool `export` has the rule for each file, and the others name it |
| A key that aula does not know in a font, a rule, the `languages` of a rule or a reading of `narration.lexicon`, for example `weigth: 700` | Ignored. For a reading, the error `lexicon-shape` in `aula.json` | An error that names the key and its place. A chapter, an `embed` and the options of a rule have the same error. `lexicon-shape` is deleted |
| A wrong value in the `languages` of a rule | Ignored | The errors of the options of a rule |
| `null` in a theme | An error for a group, a field or a rule, and a missing key in other places | A missing key at each depth: `m.mergeTheme` keeps the earlier value. `undefined` too |
| `null` in `~/.config/aula/config.jsonc` | The default, for a setting that can be absent | An error, as in `aula.json`: delete the setting |
| A text in `m.IntegerTable`, `m.DecimalTable`, `m.IntegerMatrix` or `m.DecimalMatrix` | `""` was 0, and `"0x10"` was 16 | An error: write the number, or an object of `m` |
| A backslash in a `say`, for example `C:\\Users` | The error `say-latex`, also with `pronounce` | The error `say-unclear`, and `pronounce` answers it. `say-latex` is deleted |
| One backslash in the source of a `say`, for example `\theta` or `and\or` | A tab and `heta`, or `andor`, with no error for the backslash | An error that names the escape: write a backslash as two |
| A tab or a line break in a `say`, also in the written word of `pronounce` | An error only for a line break, and not in `pronounce` | An error |
| The times in the texts of aula-cloud for an agent | Three forms, two of them with no date or no time zone | `2026-12-18 11:31 UTC` in each text |
| `\\` in the text of `m.Tex` | A backslash in the picture | A line break, as in Manim. `\\$x$` is a line break and a formula. Inside `{ }` it is an error |
| `$$…$$` in `m.Tex` | Text with no math | Display math on its own line, as in Manim |
