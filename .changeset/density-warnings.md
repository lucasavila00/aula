---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

`aula check` and `aula preview` give two new warnings on the density of the narration (#798). A paragraph of more than 45 spoken words (about 13 seconds) is a warning at the paragraph (`long-paragraph`): split it into paragraphs of 2 to 4 sentences. A chapter that speaks more than 185 words a minute, over its length with its pauses, is a warning at the chapter (`fast-chapter`): cut words, not pauses. The method's SKILL.md says how to fix each. No change to a project is necessary, but a project with long paragraphs gets new warnings.
