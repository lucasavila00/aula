---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

Each of these mistakes in a video is now an error that says what to write.

| What the author writes | Before | Now |
| --- | --- | --- |
| `m.Image` with an animated PNG | The video showed the first picture | The error `asset-file`, as for an animated WebP |
| `null` in an optional field of `aula.json` | The same as no field | The error `bad-aula-json`: write a value, or delete the field |
| `import { x } from "./x"`, with a file `x.ts` | The file loaded | The error `import-missing`, which says to write `"./x.ts"` |
| A table with a wrong letter in `rowAlignments` or `colAlignments`, or with too few letters, `rowHeights` or `colWidths` | The cells used the default | An error, as for `arrangeInGrid`. It names the letters |
| `transformMismatches` when only one object has parts with no match | The parts faded | They shrink to the centre of the picture or grow from it, as in Manim |
| `fadeTransformMismatches` when only one object has parts with no match | The parts faded | An error, as in Manim: delete the option |

These errors did not say what to write, and now they do: a letter of `arrangeInGrid`, a path of `aula.json` that is a folder, a colour name that `m.ManimColor` does not know, a layout of `m.Graph`, and a value of `--fps` or `--resolution`.
