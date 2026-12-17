---
"@beff/aula-cli": patch
---

The engine makes the list of the files of a site and the HTML of each page (`site-files`): the titles, the head, the language and the splash strings of each page, the media types, and the voices, stems and tagger files that a site copies. The built page has no English text: each splash string is a slot that `aula site` and `aula web` fill in the language of the root, and a string with no translation is an error, not English.
