---
"@beff/lonim": minor
"@beff/lonim-cli": patch
---

The engine drops the unreachable `E-SCENE-CHAPTER` and `E-SCENE-NO-CHAPTER` codes. `lonim web` holds the heavy lock for one chapter at a time.
