---
"@beff/aula": minor
"@beff/aula-cli": minor
---

New `AulaLibrary({ id, title, description, series })`: the root of a site that holds series. Its root is a landing page with one row of posters for each series, and each series has a page at `<site>/<series>/`. A series holds only videos, and gets a `description`. The player shows the series of its video and has a link "All videos" back to the root. Each video has a poster, `<video>/poster.png`. Nested series and their sections are removed.
