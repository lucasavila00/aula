---
"@beff/aula-cli": patch
---

The web app sends its first request to the narrator sooner. The build runs the script of a project once, and reads the files of a chapter (its `m.Image` pictures) just before it draws that chapter, not for every chapter before the first request.
