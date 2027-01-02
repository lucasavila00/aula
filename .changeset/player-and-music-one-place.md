---
"@beff/aula-cli": patch
---

- The error screen of a file that does not load in a card of aula-cloud has the HTTP status, as on each other page: `HTTP 403`. Before, it also had the text of the server.
- The light of the camera is drawn in one way, with or without a focus. A light with no focus changes by 2 of 255 steps or less.
- The music of `aula build --prebuilt` and `aula build-cloud` under a card that nobody speaks goes down at the first word of the next chapter also when a wait or a clip comes before that word. Before, it went down too early there, and the player that speaks in the browser did it right.
