---
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

`mix.json` of `aula mix` is a record for the host. For each video it has `files` (the name of each file), `starts` (the start of each chapter and sentence by each prebuilt voice, in seconds) and `player` (what the player of this build reads). aula-cloud keeps `player` and gives it back in `aula-host.json`, and it does not read the times, the scenes or the sounds of a video.
