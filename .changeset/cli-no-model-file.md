---
"@beff/aula-cli": patch
---

The npm package has no model file. Before, the web app of `aula web` had a copy of aula-voice's weight file (33.5 MB). Now `aula web` serves the weight file from the model cache (`GET /models/aula-voice.avw`). The first command that narrates or times a video downloads aula-voice's release v0.1.1 into `~/.cache/aula/models/aula-voice/` (approximately 34 MB), checks the SHA-256 of each file, and makes the weight file. The model card of the release has the license and the attribution of the model.
