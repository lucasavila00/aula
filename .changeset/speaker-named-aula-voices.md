---
"@beff/aula-cli": minor
"@beff/aula": patch
"@beff/aula-method": patch
---

Each aula voice now has a speaker name, and each language has a default voice. The aula voice ids are now `aula/emma` (en), `aula/dora-pt` (pt-BR) and `aula/dora-es` (es); `aula/aula` is gone. A video without a recommended narrator, and a viewer without a kept narrator setting, get the default voice of the language. A video that recommends `aula/aula` is `voice-unknown`; a player ignores a kept `aula/aula` setting and uses the recommended voice. A voice id never changes its weights: a new model is a new voice, and a retired id is ignored in the player.
