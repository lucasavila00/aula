---
"@beff/aula-cli": minor
---

`aula web` narrates in the browser, as the GitHub Pages site does: aula-voice in a worker of the page. The page gets the weight file from the server (`GET /models/aula-voice.avw`), which serves the file of the CLI's model cache (`~/.cache/aula/models/aula-voice/`). On first use the server downloads aula-voice's release v0.1.1, checks the SHA-256 of each file and makes the weight file. The server does only file work now: the routes `POST /speak` and `POST /time` are removed. The other commands (`preview`, `timeline`, `export`) still narrate or time in Node.
