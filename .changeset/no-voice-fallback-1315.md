---
"@beff/aula": minor
"@beff/aula-cli": minor
---

No voice fallback in the player (#1315): a page that is not cross-origin isolated after its one isolation reload now shows the error screen ("This page is not cross-origin isolated, so the voices cannot run.") with a Reload button, and plays nothing, instead of playing each video with aula-voice. On a page that plays, the Narrator row always shows with each voice of the table, a kept `aula.narrator` pick is never deleted because of a load failure, and a picked voice whose download fails stops the app with the error screen instead of keeping the voice that played.
