---
"@beff/aula-cli": patch
"@beff/aula-voice": patch
---

The sound of the player never tells the browser that it ends: one second of silence follows its last piece. In WebKit, sound that comes after the end now plays each time. The sound also goes to another place without a pause, so WebKit does not stop it there.
