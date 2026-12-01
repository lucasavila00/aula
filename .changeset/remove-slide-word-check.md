---
"@beff/aula-method": patch
---

Remove the slide-word check. `paragraph` no longer warns when a storyboard note contains a word such as "caption", "bullet" or "pill". The viewer never sees the note, and the word list gave false warnings. The text-on-screen checks and the picture review still find slides in the picture.
