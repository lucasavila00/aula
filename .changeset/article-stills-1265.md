---
"@beff/aula": minor
"@beff/aula-cli": minor
---

Article stills (#1265). When a video's theme has `page.slides` (the default), its article shows the still of each paragraph above its text: the last frame of the paragraph, as a PNG at `<video>/slides/c<n>p<m>.png`, drawn on the narrator's clock by the preview render task. `aula site` writes the PNG files; `aula web` draws a video's stills at the first request for one, so the article text shows at once. The stills load lazily, print with their paragraph, and take the notes of their `show` rows as their alternative text. `page.slides: false` keeps the article text only. The theme field `page.slides` is new; it gates the stills only, and no view changes yet (the slides page comes with #1262).
