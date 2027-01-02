---
"@beff/aula-cli": patch
---

- The error screen of a file that does not load in a card of aula-cloud has the HTTP status, as on each other page: `HTTP 403`. Before, it also had the text of the server.
- The light of the camera is drawn in one way, with or without a focus. A light with no focus changes by 2 of 255 steps or less.
- In `aula build --prebuilt`, `aula build-cloud` and `aula export`, when nobody speaks the card of a chapter, the music of the chapter before it goes down at the first word or clip of that chapter, also when a wait comes before it. Before, the build did not count a wait or a clip, and the player that speaks in the browser did not count a clip.
