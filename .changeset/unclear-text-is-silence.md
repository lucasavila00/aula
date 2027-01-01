---
"@beff/aula-voice": minor
---

`loadVoice` has the option `unclear`: the voice can be silent for a part of a text that aula cannot read.

**Before:** a text with such a part, for example "Your meeting is on 3/4 at the bank.", was always an error, and the voice said nothing of it.

**Now:** the page chooses. `"error"` is the value with no option.

```js
const voice = await loadVoice({ language: "en", unclear: "silence" });
await voice.speak("Your meeting is on 3/4 at the bank.");
// "Your meeting is on, at the bank."
```
