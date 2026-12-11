---
"@beff/aula": minor
"@beff/aula-cli": minor
---

Article stills (#1265). The article of each video shows a picture above each paragraph: the last frame of the paragraph, painted in the browser by the web app when the article page loads, with the player's engine (sampler and painter), and kept in RAM so each still is painted once. `aula site` writes only the placeholders (chapter and frame) and no picture files; `aula web` serves the same pages. The stills always come with the article (no new theme field), and no view changes yet (the slides page comes with #1262).
