---
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

**`aula check` and the builds give the error `say-unclear` for a first word of a sentence that is a name or another word.**

**Before:** in a Spanish video, "Lee llegó tarde." was spoken with the verb "lee" (reads), and not with the name. `aula check` said nothing.

**Now:** `aula check` stops, and you choose:

```text
error[say-unclear]: "Lee" has 2 readings
  1. pronounce("Lee", { ipa: "ˈlee" })
  2. pronounce("Lee", { ipa: "ˈli" })
```

The rule is the same in English, Portuguese and Spanish. In English it finds, for example, "Nice won the match." and "Reading is a town in England."
