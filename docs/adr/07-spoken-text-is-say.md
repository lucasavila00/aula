# ADR 07: Spoken text is a `say`

One kind of text has one form. So a word that later needs a reading does not change the form of its text.

1. **Each text that the narrator speaks is a `say`:** a row of a chapter, the `heading` of `AulaChapter` and the `title` of `AulaVideo`. It takes no `${…}` other than `pronounce`, for a word that needs a reading:

   ```ts
   heading: say`Why ${pronounce("lead", { say: "led" })} pipes failed`
   ```

2. **A plain string is only for text that is never spoken**, for example an id or the text of an `m.Text`.
3. **A string where a `say` goes is an error with the fix.** The types do not accept it ([ADR 51](51-aula-checks-the-types.md)). At run time, it is an error at the line of the call.
4. **A new field of the API takes one of the two, never both.** The narrator speaks it, or not.
