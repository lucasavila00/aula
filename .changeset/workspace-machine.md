---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

The web app keeps the files that show, their list of videos and the chosen video in one place: one state and one function that changes it. Two fixes come from it. When you open a zip of two or more videos again, the chosen video is built from the new files. Before, its build stopped, and a seek to a chapter that was not drawn waited for ever. And in `aula web`, an edit on disk after a zip opened shows the folder's videos again. Before, the page ignored edits until a reload.
