---
"@beff/aula": minor
"@beff/aula-cli": minor
---

There is no `<video>/article.json` anymore (#1283). `aula site` writes no data file of an article and `aula web` serves none: the article route reads the title, the chapter headings, the paragraphs and the theme from the loaded video, as the player does, and the loading splash stays until the video loads. A link to a section of the article (`#c<n>p<m>`) still scrolls there, also opened cold. `<video>/index.md` stays, with the same text as Markdown.
