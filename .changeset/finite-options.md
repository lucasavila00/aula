---
"@beff/aula": minor
"@beff/aula-cli": patch
---

The engine drops the unreachable `E-SCENE-CHAPTER` and `E-SCENE-NO-CHAPTER` codes. `aula web` holds the heavy lock for one chapter at a time.
