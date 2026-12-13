---
"@beff/aula": minor
"@beff/aula-cli": minor
---

`aula.json` requires `language` (#1449): `"en"` or `"pt-BR"`, as in `{ "entry": "./index.ts", "theme": "./theme.ts", "language": "en" }`. English is `"en"`: it covers the British and the American voices. A missing `language`, a field that is not in the format, or a value of the wrong type is `bad-aula-json`, with the error of the format.
