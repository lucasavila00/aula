---
"@beff/aula-cli": minor
"@beff/aula-cloud": minor
---

Add `aula build`: it checks, narrates the cloud voice with `--narration` and makes the site in one process, and with `--json-metadata` writes the metadata file of contract 1. A check error writes the errors in the metadata file, writes no site and exits with 0. The narration protocol types and Beff parsers are shared in `aula-cloud-core`, the Worker parses each narration request with them, and the player reads `aula-cloud-voice.json` with its voice, build and cue hashes. The site carries the cloud voice meta, `aula-cloud-voice.json` and the finished cues at `aula-cue/<hash>`.
