---
"@beff/aula-cli": patch
---

The web player runs its workers on the worker pool of the CLI (#939): the build, the frames and each cue of the narration are tasks on Web Workers, with the same pool core and the same cue task as `aula export`. The page compiles the engine one time for all its workers. A cue gives the same bytes in the player and in the CLI.
