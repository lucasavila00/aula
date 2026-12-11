---
"@beff/aula": minor
"@beff/aula-cli": minor
---

Text export for agents (#1263): `aula site` writes `<video>/index.md` for each video whose theme leaves `page.article` on — its title, chapter headings and paragraph text as Markdown — and `llms.txt` at the site root listing them; `aula web` serves the same files. Each page of such a video links the file with `<link rel="alternate" type="text/markdown">`, and the title block's Markdown button (next to the Video/Article switch) opens it in the browser as text. A video with `page.article: false` has none of these.
