---
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

**Before:** a player of aula-cloud first loaded three JSON files: the data of its page (`page-<hash>.json`), the host data (`aula-host.json`) and the site list (`site-<hash>.json`). `aula build --for-server` wrote a site with these files.

**Now:** aula-cloud writes all that the player needs into the page, in the element `aula-start`, so the first request of a player is for the times of its video. The URL of a file names its video: `<app>/s/<site>/<video>/<name>`. `aula build <out> --for-server` writes only `<out>/aula-build.json`.

For aula-cloud: a database table changed. Start the servers with no data.
