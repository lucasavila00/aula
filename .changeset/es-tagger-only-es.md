---
"@beff/aula-cli": patch
"@beff/aula": patch
---

The tagger of pt-BR or es loads only for a root whose `aula.json` language is that language. An en or pt-BR page has no URL of the Spanish tagger, `aula web` does not serve its files there, and `aula site --copy-assets` does not copy them.
