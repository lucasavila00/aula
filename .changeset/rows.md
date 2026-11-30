---
"@beff/lonim": minor
"@beff/lonim-cli": minor
---

A chapter is a list of rows, and each move is a function. The text and the notes are data: lonim reads them with no animation code, and calls a move only when it draws the picture.

```ts
export default defineChapter({
  heading: "A bank in two columns",
  metaphor: "the bank as a two-column balance sheet.",
  rows: () => {
    const sheet = kit.BalanceSheet([], [], { unit: 0.07 });
    return [
      kit.paragraph({ sources: [README], mechanism: "…", labels: ["loans"] }),
      say("A bank owns loans."),
      show("the loans block rises on the left", (s) => {
        s.play(sheet.to({ assets: LOANS }), { runTime: 0.8 });
      }),
      say("Equity is the gap."),
      show("the gold equity block pulses"), // no function: an open move
    ];
  },
});
```

The old body API is removed, with no alias:

- `body: (c) => { … }` → `rows: () => [ … ]`. `c.paragraph()`, `c.say(text)` → `paragraph()`, `say(text)`, imported from `@beff/lonim`.
- `c.show(note)` and the code below it → `show(note, (s) => { … })`. A `show` with no code → the hold `show(note, () => {})`. `c.todo(note)` → the open move `show(note)`.
- `c.play`, `c.add`, `c.remove`, `c.wait`, `c.fadeAll`, `c.canvas`, `c.time` → the same calls on `s`, the scene of a move. Its type is `m.Scene` (was `Chapter`).
- `c.text()`, `c.position` and `c.onEnd` are removed. A kit rule on the text is a paragraph check: `paragraph((p, chapter) => findings)` returns `Finding[]`, with `p` a `CheckedParagraph` (with its `index`) and `chapter` a `CheckedChapter` (with `number` and `count`). A rule on the picture calls `s.warn(code, message, at?)` in a move.
- `runChapter(chapter, pass)` and the `Pass` type → `readChapter(chapter, { theme })` (the text, no move runs) and `renderChapter(chapter, { theme, metaJson })`. `runTitle` → `renderTitle`. In `@beff/lonim/run`, `textPass` → `readProjectChapter`, `renderPass` → `renderProjectChapter` (no `text` option), `PassResult` → `ChapterResult`.
- `E-CHAPTER-TEXT-DEPENDS-ON-TIME` and `E-CHAPTER-REENTRANT` are removed. `E-CHAPTER-ROW-IN-MOVE` is a `say`, `show` or `paragraph` call while a move runs, or a scene call from inside an updater.
- `lonim build` has no `todo` step (`E-BUILD-TODO` is removed). `lint`, `render`, `chapter` and `build` report each open move as `E-CHAPTER-OPEN-MOVE`. `check --json` and `validate --json` give `open` in place of `todos`.

To change your chapter modules, install this version, then run the codemod from a lonim checkout and your formatter:

```bash
node scripts/codemods/rows.ts <folder> ...
```

It keeps the statements in their order, so a converted chapter gives the same script and the same Lottie. The statements before the first row stay before `return [`; a `c.` call there moves to the start of the first move. A declaration in a move that a later move uses becomes a `let` before `return [`, with the type that TypeScript infers. The codemod stops with `file:line` for what it cannot convert: code after a `say` with no `show` above it (add a `show` there), a row inside a loop or a condition, a use of `c` outside a move, `c.onEnd`, and a local name `paragraph`, `say` or `show`. Change kits by hand: a kit `paragraph(c, notes)` becomes a function that returns `paragraph(check)`.
