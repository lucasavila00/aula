---
"@beff/aula-cli": patch
"@beff/aula-cloud": patch
---

A host can recommend a voice for every video of a page: `<meta name="aula-recommended-voice" content="<voice>">`. The player starts with that voice, and "Use recommended" gives it. A voice that the viewer picked stays. aula-cloud recommends the cloud voice, so a video on aula-cloud speaks the cues of its build at once: the player downloads no model of the voice that the video recommends. A site of `aula site` has no such element and does not change.
