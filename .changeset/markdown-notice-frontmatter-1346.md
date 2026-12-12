---
"@beff/aula": patch
"@beff/aula-cli": patch
---

The notice of a video in its Markdown and in `llms.txt` is marked as a notice (#1346, #1347): `aula site` writes `<video>/index.md` starting with a YAML front matter block (`title:` and `notice:`, each a double-quoted string) before the `#` title when the video has a notice, and no front matter when it has none — no bare first line. In `llms.txt`, a notice that every video shares is written once as a `> Notice: …` blockquote under the site title with nothing after the links; when the notices differ, each video that has one has `: Notice: …` after its link, so it is not read as the description of the link.
