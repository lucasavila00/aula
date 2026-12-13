---
"@beff/aula-bundle": patch
---

`Parsers.Hosts` now requires `language` (`"en" | "pt-BR" | "es-419"`) on a built page's hosts (#1459 follow-up): the page build always writes it and `aula site`/`aula web` rewrite it from each root's `aula.json`, so a missing or out-of-union language is a parse failure in the same one-error family as a missing host family, instead of a wrong-typed optional that used to be silently dropped.
