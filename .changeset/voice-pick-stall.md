---
"@beff/aula": patch
"@beff/aula-cli": patch
---

A pick of a voice in the player no longer stops playback with no end. Before, after a pick, the player started only when 2 seconds of the speech of the next chapter were ready. When the chapter at the position had 60 seconds or more left, the build did not make the next chapter yet, so the player waited for it forever, with no error. Now a start after a pick uses the rule of every start: it plays when 2 seconds after the position are ready. Also, when the build stops with less than 2 seconds ready after its place while the player waits there, the player shows the error screen.
