---
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

**When a word or a number has more than one reading, the error gives each reading as a line that you can copy.**

**Before:** the error `say-unread` said that a text was not clear, and you wrote the sounds yourself:

```text
error[say-unread]: say: "200" is not clear: the number is "duzentos" or "duzentas", and aula does not know the gender of its noun
  fix: write "duzentos" or "duzentas" in words; or, to keep "200" in the captions, give its sounds: ${pronounce("200", { ipa: "…" })}
```

**Now:** there is one error, `say-unclear`, in place of `say-unread`. When aula knows the readings, each line works as it is:

```text
error[say-unclear]: "200" has 2 readings
  1. pronounce("200", { ipa: "duˈzẽtʊs" }) for "duzentos"
  2. pronounce("200", { ipa: "duˈzẽtɐs" }) for "duzentas"
```

- When aula knows no reading (a formula, `10-20`), the error says what to write, as before.
- For the title, each line is an entry of the video lexicon.
- A note (`unknown`, `unsure`) also has its line, with the sounds that the voice gives the word. `aula check --json` has them in `ipa`.
