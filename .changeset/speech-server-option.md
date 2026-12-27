---
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

**Before:** `aula export` and `aula build --prebuilt` spoke only the voice of aula. For a video with a voice of aula-cloud, they gave an error with no way to get this voice on your computer.

**Now:** they take `--speech-server <url>`, the URL of a server that speaks the other voices. Each sentence stays in the asset cache, so the server speaks it one time. Without the option, the error says to ask an admin of the install for a URL. No output has the path of the URL, which can be a secret.

`aula export --narrator <voice>` takes a voice of the server too.
