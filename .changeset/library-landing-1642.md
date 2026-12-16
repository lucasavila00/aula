---
"@beff/aula": minor
"@beff/aula-cli": minor
---

New `AulaLibrary({ id, title, description, series })`: the root of a site that holds series. Its root is a landing page with one row of cards for each series, and each series has a page at `<site>/<series>/`. A series holds only videos, and gets a `description`. The player shows the series of its video and has a link "All videos" back to the root. Nested series and their sections are removed. `AulaVideo` has a required `thumbnail: (theme) => m.Mobject`: the picture of the video in the lists, drawn in the page (`thumbnail-missing`, `thumbnail-invalid`); `aula preview <out> thumbnail` writes it. The pages have no `og:image`.
