---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

aula-cloud: an agent can stop a build or the work on an MP4 file, with the new MCP tool `stop`.

**Before:** Only a person could stop them, in the web app. An agent had only `retry`.

**Now:** `stop` takes the id of a build or of a file. It ends the programs of the work, and the next work of the queue starts. `retry` then makes the build again, and `export` makes a new file. `list` also shows the id of a build that waits or runs.
