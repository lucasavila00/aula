---
"@beff/aula-cli": minor
"@beff/aula-method": patch
---

The player hides the **Narrator** setting in aula-cloud when a video has only one narrator. The video always plays with that narrator, also when the viewer picked another voice on an earlier video. The button "Use George" shows only if George is one of the voices of the video. To give the viewer a choice, add a second narrator to `preNarrators`.
