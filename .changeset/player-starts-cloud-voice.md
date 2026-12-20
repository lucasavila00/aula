---
"@beff/aula-cli": minor
"@beff/aula-cloud": minor
---

The voices of aula-cloud have real ids: `cloud-aura2/pandora` (en), `cloud-aura2/aquila` (es) and `cloud-gemini/kore` (pt-BR), in place of `cloud/voice`. The page data of a site has a new field, `narrator`: `aula build --narration` writes the voice of the build there, and `aula site` writes `null`. The player starts with that voice, "Use recommended" gives it, and the dialog of the voices lists it first. A voice that the viewer picked stays. On aula-cloud, a video speaks the cues of its build at once: the player downloads no voice model. The narration service of aula-cloud has a new request, `GET /narrator`, that gives the voice id.
