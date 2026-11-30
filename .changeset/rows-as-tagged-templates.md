---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

The text of a row is a tagged template, so it stays on the line of its call with any formatter, and `grep` prints the script and the storyboard. `aula timeline` prints the chapter file and the notes of each paragraph.

```ts
paragraph`the one mechanism that the viewer must understand.`({ sources: [EPISODE] }), // @beff/aula-method
say`The next words of the narration.`,
show`what changes on screen`, // an open move
show`what changes on screen`((s) => { … }), // a move
show`the picture holds`(() => {}), // a hold
```

The old call forms are removed, with no alias. Change each chapter with these replacements:

- `say("…")` → ``say`…` ``
- `show("…")` → ``show`…` ``
- `show("…", f)` → ``show`…`(f)``
- `paragraph({ sources, mechanism: "…", labels })` (`@beff/aula-method`) → ``paragraph`…`({ sources })``

In each text, remove the escapes of quotes, and put a backslash before a backtick, a backslash and `${`. A `${…}` or a line break in the text is an error.

- `@beff/aula`: `say` and `show` take only a `TemplateStringsArray`. `show` returns an `OpenMove`, a row that takes the move function. `paragraph(check?)` is `paragraph(notes?, check?)`: `notes` is a record of strings and lists of strings, which `timeline` prints. `CheckedParagraph` has `notes`. `tagText` gives the text of a row tag, for a kit's own tag.
- `@beff/aula-method`: ``paragraph`mechanism`({ sources }, check?)``. `labels` is removed, with the label checks (more than three words, a repeat of the narration, a dashed shape with no attribution label). `ParagraphNotes` is `{ sources, mechanism }`.
- `@beff/aula-cli`: `timeline` prints the chapter file after the chapter heading, and one line for each note under each paragraph.
