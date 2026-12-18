---
"@beff/aula": minor
"@beff/aula-method": minor
---

A rule gives a `summary`: one sentence on what it finds. `reference/kits.md` of `@beff/aula-method` has one generated table of the rules of the method, their default severity, their options and their values for each language, and `pnpm check:static` checks that it is current. The method docs give a rule id and link to that table; no other file copies a rule default or lists the rules. A rule that a project writes gives `summary` too.
