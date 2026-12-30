---
"@beff/aula-cli": minor
---

aula-cloud: each dialog with a form starts in its field, and shows each error at its field.

**Before:** Rename of a draft did not start in its field. A name with only spaces closed the dialog with no message. An empty name, and an empty text of an issue or of a comment, showed a message of the browser.

**Now:** Rename starts in its field. An empty name and an empty text show why at the field, and the dialog stays open.
