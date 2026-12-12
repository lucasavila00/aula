---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

The style rules of `aula check` move out of the core into `@beff/aula-method` (#1392). The core holds no style rule: it gives read-only facts (the stage after each animation, with measured boxes and a spatial query, the text of each paragraph and chapter, the narrator's clock of each move and paragraph, the videos of the folder) and calls the hooks of the rules of the theme, `theme.ruleSet` (`Rule`, `Hooks` and the fact types are exported from `@beff/aula`). `rules` of `@beff/aula-method` has every rule that was in the engine, with the same codes, messages and hints; a kit gives them in the `ruleSet` of its theme, and adds its own rules on the same API. `paragraph(notes, check)` loses its `check`, and `Check`, `Finding`, `CheckedParagraph`, `CheckedChapter` and `Screen` are removed: a paragraph check is now a rule with a `paragraph` hook. A video whose theme gives no rules gets no style finding. A rule that throws is an error (`rule-threw`).
