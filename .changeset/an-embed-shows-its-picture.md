---
"@beff/aula-cli": patch
---

aula-cloud: a video in a page of another site, on its own page and in the card of a chat shows its picture before the player loads. The code of **Share** has a dark background and `loading="lazy"`, so the box of the video is not white while it loads. A code that you pasted before continues to work: add `background:#111` to its `style` to get the dark box.
