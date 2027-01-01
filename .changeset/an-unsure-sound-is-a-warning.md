---
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

A word whose sounds can be wrong is the warning `sound-unclear`, and the severity `note` is gone.

**Before:** a first word that can be a name ("Lee llegó tarde.") was the error `say-unclear` and stopped each command. A word that aula does not know was the note `unknown`, and a word that it is not sure of was the note `unsure`.

**Now:** the three are one warning, at the line of the `say`, one time for each word of a video. It has the sounds to copy:

```text
12:5 warning[sound-unclear]: "Lee" is the first word, and can be a name: the voice of aula says pronounce("Lee", { ipa: "ˈlee" }); the name is pronounce("Lee", { ipa: "ˈli" })
```

- No command stops because of it, also with `"warningsAreErrors": true`: another voice can say the word right.
- The count lines have no notes: `one: 0 errors, 1 warning`.
- The field `notes` of `aula check --json`, and the fields `notes` of the video and of a chapter and `unclear` of an item of `aula timeline --json`, are gone. The warnings are in `findings`. The `notes` of a paragraph stay.
- `say-unclear` is only for a text with no clear words, such as `1024 files` or `x²`.
