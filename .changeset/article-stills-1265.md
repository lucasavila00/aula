---
"@beff/aula": minor
"@beff/aula-cli": minor
---

Article stills (#1265). The article of each video shows a picture below each paragraph's text: the last frame that shows only that paragraph's completed picture. The web app draws it with its one engine: the build worker draws each chapter on the estimated clock of its script, in the order of the page, and the render worker paints the stills. Each still is kept in RAM, so it is painted one time. `aula site` writes no picture files. The stills always come with the article (no new theme field).
