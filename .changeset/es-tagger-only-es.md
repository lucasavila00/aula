---
"@beff/aula-cli": patch
"@beff/aula": patch
---

Each tagger loads the first time the captions of its language need tags, and never before: a root loads only the tagger of its `aula.json` language. An en or pt-BR page has no URL of the Spanish tagger, `aula web` does not serve its files there, and `aula site --copy-assets` does not copy them.
