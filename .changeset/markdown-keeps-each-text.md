---
"@beff/aula-cli": patch
---

The Markdown of a video and `llms.txt` keep each character of the text.

**Before:** a Markdown reader did not show the `<T>` of `Vec<T>`, and showed `&lt;` as `<`.

**Now:** it shows the text as the author wrote it. The same is true for a text that starts with `---`, and for a text with a line break.
