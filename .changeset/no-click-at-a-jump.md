---
"@beff/aula-cli": patch
---

**Before:** a jump back to another chapter could make a click in the sound of the player. The sound of the old place fades out in 10 ms, and its samples could be gone before the end of the fade.

**Now:** the player keeps the samples of the old place until its fade ends. A jump has no click.
