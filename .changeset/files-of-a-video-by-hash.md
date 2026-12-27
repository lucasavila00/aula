---
"@beff/aula-cli": patch
---

**Before:** `aula build` copied the clips of a video into `<video>/media/`. The option `--thumbnails` wrote a PNG file of each video into another folder.

**Now:** the clips are in `aula-mix/` with the other files of the videos, as `<hash>.<extension>`. A clip that two videos play is one file. `aula mix` also makes the PNG file of each video there, and `--thumbnails` is gone.

For aula-cloud: a database table changed. Start the servers with no data.
