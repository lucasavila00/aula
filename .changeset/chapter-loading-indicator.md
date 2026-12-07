---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

The web app shows a loading indicator when a click on a chapter must wait: a ring and "Loading…" on the picture, and a small ring on the line of the chapter. It shows only for a wait longer than 150 ms, it is a status line for a screen reader, and its rings do not turn with reduced motion. A click on a chapter while the narrator speaks a cue of another chapter no longer waits for the end of that speech: the new chapter is drawn at once.
