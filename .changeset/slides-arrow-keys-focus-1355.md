---
"@beff/aula": patch
"@beff/aula-cli": patch
---

Slides (#1355): on the slides page, Left and Right now step the slides wherever the focus is in the app — on Next, Previous, a progress dot, a Chapters-list link, a tab, a select or the body — including right after clicking one of those controls, with no other click needed. The one exception is a text field (`input` of a text type, `textarea`, `[contenteditable]`), where Left and Right move the caret and the slides do not move. Home and End keep their rule: they walk the slides only when the focus is not in a link or a button.
