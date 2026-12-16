---
"@beff/aula-cli": patch
---

The engine writes all of aula's Markdown with one writer and one escape rule: the `index.md` of a video and the `llms.txt` of `aula site` and `aula web` (unchanged), and the script Markdown, whose title, headings, paragraphs and embed lines now escape their Markdown marks.
