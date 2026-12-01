---
"@beff/aula-cli": patch
---

A chapter that does not load no longer stops `aula check` and `aula preview` for the other chapters:

- The chapter that does not load is an error finding of that chapter, with its load error. It counts as empty for the narration estimate.
- With chapter names, `check` and `preview` check or draw the named chapters.
- With no chapter names, `check` reports every chapter that does not load, and checks the others.
