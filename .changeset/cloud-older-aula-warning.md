---
"@beff/aula-cloud": minor
---

aula-cloud now warns when a video was made with an older aula than the app. The draft page, the commit page and the card of `show` show: "Made with aula 0.38.0. This app is on 0.41.0, so this video misses newer player features. Update @beff/aula-cli to 0.41.0." Publish stays enabled. The MCP tool `list` says `aula 0.38.0 (the app is on 0.41.0)`. A published video plays on the player of its version and has no warning.
