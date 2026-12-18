---
"@beff/aula-cli": minor
"@beff/aula-player": minor
---

The player owns all its UI text. The `index.html` of the player has only three slots: `{{aula:lang}}`, `{{aula:title}}` and `{{aula:data}}`. It has the splash text of each language, and shows the text of the page's `lang` with CSS, also with JavaScript off. `player-page` and `site-files` of the engine take no splash strings and no view labels. A host writes the title of the video in `<title>` and `og:title`; the player adds the label of the view when it starts.
