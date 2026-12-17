---
"@beff/aula": minor
"@beff/aula-cli": minor
---

A command names a chapter by its number, as the chapter list of the page shows it: `aula check 2`, `aula preview <out> 2:40`, `aula timeline 0` (0 is the title card). The command loads only the modules of the chapters that it names, so a half-written chapter does not stop the check of another one. A chapter module that throws when it loads, or that has no `AulaChapter` as its default export, is now an error of that chapter only, with its number (`video <id>, chapter 2: …`). Every message names a chapter by that number (0 is the title card), so it can be copied into a command: `aula check` reports it and checks the other chapters and the other videos, and `aula web` shows the other videos. `resolveChapters` takes the numbers of the chapters to load.
