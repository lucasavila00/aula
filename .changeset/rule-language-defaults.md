---
"@beff/aula": minor
"@beff/aula-method": minor
"@beff/aula-cli": patch
---

A rule can give options for each narration language with `Rule.languages`: the language of the root's `aula.json` selects them. The `fast-chapter` rule of the method uses 165 words a minute and `long-paragraph` uses 40 words for pt-BR and es, so a pt-BR or es root needs no copy of these limits in its `theme.ts`. An option given in the rules of the theme wins in every language.
