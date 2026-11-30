---
"@beff/lonim": minor
"@beff/lonim-cli": patch
---

`m.options()` no longer checks for NaN and Infinity itself: kits type numeric options with a finite-number Beff format, and `m.Plain<T>` types the options argument and defaults. The engine drops the unreachable `E-SCENE-CHAPTER` and `E-SCENE-NO-CHAPTER` codes. `lonim web` holds the heavy lock for one chapter at a time.
