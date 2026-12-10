# ADR 07: Spoken text is a say

## Context

The narrator speaks the rows of a chapter, the heading of each chapter and the title of the video. A row was always ``say`…` ``. The `heading` of `AulaChapter` and the `title` of `AulaVideo` took two forms: a plain string, "the usual form", or a `say` when a word needed `pronounce` ([#499](https://github.com/lucasavila00/aula/issues/499)). So one kind of text had two forms. An agent had to learn when to change from one form to the other, and a heading that later needed a reading had to change its form ([#1128](https://github.com/lucasavila00/aula/issues/1128)). [#1132](https://github.com/lucasavila00/aula/issues/1132) made a reading one value with the same shape in `pronounce` and in the video lexicon; the text around a reading still had two forms.

## Decision

1. **Each text that the narrator speaks is a `say`.** A row, the `heading` of `AulaChapter` and the `title` of `AulaVideo` take only ``say`…` ``. A word that needs a reading gets `pronounce` in its `say`, in the same way in each place: ``heading: say`Why ${pronounce("lead", { say: "led" })} pipes failed` ``.

2. **A plain string is only for text that is never spoken.** Ids, the `title` of `AulaSeries` (text of the page), the `metaphor`, the notes of a `show`, the text of an `m.Text`, file paths and other metadata are plain strings.

3. **A string where a `say` goes is an error with the fix.** The types do not accept it, so `tsc` finds it. At run time (plain JavaScript, or a type that was cast away), it is an error at the line of the call that names the fix: ``AulaChapter: write heading: say`…`, not a string``.

4. **The rule for a new field of the API.** A field that the narrator speaks is a `SayRow`. A field that the narrator does not speak is a string. A field never takes both.

## Rejected options

- **A string or a `say` (the old form):** two forms for one kind of text, and a change of form when a word needs a reading.
- **A string with readings from the video lexicon only:** a reading that depends on the context needs `pronounce`, and `pronounce` goes only in a `say`.

## Consequences

One form for all of the narration: the narration of a video is the `say` values of its source, and a search for ``say` `` finds each text that the narrator speaks. A text with no reading is a little longer to write (``say`Summary` `` and not `"Summary"`). A test or a tool that makes a spoken text from a value at run time cannot put it in a `say`: a `say` takes no `${…}` other than `pronounce`, so the source shows the words that the narrator speaks.
