---
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

**`aula check` and the builds give the error `say-two-readings` for a first word of a sentence that is a name or another word.**

**Before:** in a Spanish video, "Lee llegó tarde." was spoken with the verb "lee" (reads), and not with the name. `aula check` said nothing.

**Now:** `aula check` stops, and you choose:

```text
error[say-two-readings]: "Lee" has two readings at the start of a sentence: "lˈee" or "lˈi"
  fix: choose one with pronounce("Lee", { ipa: "…" }) or in the video lexicon, or write the sentence so that it does not start with "Lee"
```

The rule is the same in English, Portuguese and Spanish. In English it finds, for example, "Nice won the match." and "Reading is a town in England."
