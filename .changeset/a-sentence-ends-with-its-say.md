---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
"@beff/aula-voice": minor
---

**A sentence ends only at the end of a `say`. Write each sentence in a `say` of its own, and each short word in full.**

**Before:** a `say` could have two or more sentences. aula looked for the points that end a sentence, with a list of the short words of each language. A short word that was not in the list, such as "Sta." or "min.", cut the sentence in two, with a pause in the middle.

```ts
say`Picture a bank as two columns. The left column holds what the bank owns,`,
say`e.g. loans, with a slice of cash on top.`,
```

**Now:** a `say` that ends with `.`, `!`, `?` or `…` ends a sentence, and a `say` with another end goes on in the next one. One of these marks with more text after it in the same `say` is the error `say-unclear`. So is a short word with its point, in each place, and the error has the words to write.

```ts
say`Picture a bank as two columns.`,
say`The left column holds what the bank owns,`,
say`for example loans, with a slice of cash on top.`,
```

| Before | Now |
| --- | --- |
| `say` with two sentences | Two `say` items. A move starts with the `say` above it: put the `show` below the `say` with its first word |
| `e.g.`, `etc.`, `Mr. Lee`, `No. 5` | `for example`, `et cetera`, `Mister Lee`, `number 5` |
| `U.S.`, `J. Smith` | `US`, `J Smith` |
| `9:30 a.m.` | `9:30 am` |
| A title or a heading with two sentences | One sentence |

To keep a short word in the captions, give its sounds: `${pronounce("Dr.", { ipa: "ˈdɒktə" })}`.

In `@beff/aula-voice`, `speak` and `audio` take one sentence or a list of sentences:

```js
// Before
await voice.speak("It ends. Then it starts.");
// Now
await voice.speak(["It ends.", "Then it starts."]);
```

The `word` of an `ipa` still counts from the first word of the whole text. `aula speak --text` and a narration URL of aula-cloud take one sentence.
