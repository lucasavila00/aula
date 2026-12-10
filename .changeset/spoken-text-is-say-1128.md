---
"@beff/aula": minor
"@beff/aula-method": minor
---

Breaking: the `title` of `AulaVideo` and the `heading` of `AulaChapter` take only ``say`…` `` (#1128). Each text that the narrator speaks is a `say`; a plain string is only for text that is never spoken (ids, the `title` of `AulaSeries`, the `metaphor`). A plain string there is a type error, and at run time an error at the line of the call with the fix: ``AulaChapter: write heading: say`…`, not a string``.

- `heading: "Double the side"` is now ``heading: say`Double the side` ``.
- `title: "Inside the Rust Engine"` is now ``title: say`Inside the Rust Engine` ``; import `say` in the video module.

`narrationScript` takes the `titleParts` of the title, not its `title` string. ADR 07 has the decision and the rule for a new field of the API: a field that the narrator speaks is a `SayRow`, any other text is a string. The skill's rule "Said right" shows only the `say` form.
