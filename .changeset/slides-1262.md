---
"@beff/aula": minor
"@beff/aula-cli": minor
---

A slides page for each video (#1262): `<video>/slides/`, with one slide for the title, one for each chapter and one for each paragraph — its last frame, with its text and a shadow in the same frame, painted live in the browser by the video renderer. A theme field `page.slides` (on by default) turns it off, with no Slides entry in the view switch. With it on, `aula check` gives `slide-empty` for a paragraph whose last frame has no picture.
