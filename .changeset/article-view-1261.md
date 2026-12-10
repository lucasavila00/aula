---
"@beff/aula": minor
"@beff/aula-cli": minor
---

Views of a video (#1260, #1261). `aula site` and `aula web` write an article for each video: `<video>/article/`, with all its text on one page, a heading for each chapter, the paragraphs and their sources. The player and the article have a view switch (Video, Article) under the title. A URL can name a place: `#c2` is chapter 2 and `#c2p3` is paragraph 3 of chapter 2. The player opens paused there, and the switch opens the other view at the same place. The theme field `page.article` (default `true`) turns the article off. `@beff/aula` exports `isPath`, the rule of `@beff/aula-method` for a source that is a path.
