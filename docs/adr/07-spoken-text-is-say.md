# ADR 07: Spoken text is a `say`

One kind of text has one form. So a word that later needs a reading does not change the form of its text.

1. **Each text that the narrator speaks is a `say`:** a row of a chapter. It takes no `${…}` other than `pronounce`, for a word that needs a reading:

   ```ts
   say`Why ${pronounce("lead", { ipa: "ˈlɛd" })} pipes failed.`
   ```

2. **A plain string is only for text that is never spoken**, for example an id, the text of an `m.Text` or the `heading` of a chapter. The card shows the heading, and the narrator does not read it ([ADR 85](85-item-0-is-the-card.md)).
3. **A string where a `say` goes is an error with the fix.** The types do not accept it ([ADR 51](51-aula-checks-the-types.md)). At run time, it is an error at the line of the call.
4. **The title of a video is the one exception.** `aula.json` is data, so the `title` there is a plain text, and the narrator speaks it. A word of it that needs a reading goes into the lexicon of the theme.
5. **A new field of the API takes one of the two, never both.** The narrator speaks it, or not.
