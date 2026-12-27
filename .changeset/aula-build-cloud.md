---
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

**Before:** a server that shows videos ran three commands for one build: `aula build --json-metadata`, `aula narrate` and `aula mix`. It gave the speech from one command to the next, and joined their records.

**Now:** it runs one command, `aula build-cloud <out> --language <language> --cloud <origin> --speech-server <url>`. The command checks the videos, speaks the sentences that the asset cache does not have, and saves all that plays the videos in `<out>`, with one record, `build.json`. It always runs in the sandbox. `aula narrate`, `aula mix` and `--json-metadata` are gone.

The files that aula downloads are in the folder `cdn/` of the asset cache, and the code of a video in the sandbox reads only that folder.

For aula-cloud: the server keeps one asset cache for all builds in the volume `builds`, so a build speaks only the new sentences, also after a build that failed or stopped. The log of a build has a step for each part of the command: `check`, `speak` and `save`.
