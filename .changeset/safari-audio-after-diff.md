---
"@beff/aula-cli": patch
"@beff/aula": patch
"@beff/aula-method": patch
---

Web app: after a pause and a switch away (a tab or a diff), play starts the sound again on Safari. While the audio is interrupted, the click calls `AudioContext.resume()` so Safari can keep that call for the gesture.
