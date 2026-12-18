---
"@beff/aula-cli": patch
"@beff/aula-player": patch
---

Live edits in `aula web` no longer stop the app when it asks the narrator for a cue that it spoke before. The narrator now copies the word-time arrays of a kept speech as well as its samples, so transferring a speech to the page does not detach the copy that the worker keeps.
