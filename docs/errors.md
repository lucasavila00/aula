# Errors

Every command prints problems in one format: JS errors, engine rules, `check`, `lint`, `guard`, `validate`, and build and web failures. The format is plain text for agents: one header line, the place, and indented notes.

## The diagnostic format

This chapter calls `c.say` before the first `c.paragraph`:

<!-- snippet: packages/lonim-cli/src/fixtures/errors/say-first.ts -->
```ts
import { defineChapter } from "@beff/lonim";

export default defineChapter({
  heading: "Say first",
  metaphor: "a sheet",
  body: (c) => {
    c.say("Words before the paragraph.");
  },
});
```

The diagnostic:

<!-- snippet: packages/lonim-cli/src/fixtures/errors/say-first.diagnostic.txt -->
```text
error[E-CHAPTER-NO-PARAGRAPH]: c.say: called before the first c.paragraph
 --> packages/lonim-cli/src/fixtures/errors/say-first.ts:7:7
  |
7 |     c.say("Words before the paragraph.");
  |       ^
  = hint: start the paragraph first: c.paragraph()
```

- The header is `<severity>[<code>]: <message>`. The severity is `error` or `warning`. The code is stable.
- The first place (`-->`) is the chapter line, with the source line and a caret under the called name. When a kit function fails, the kit frames follow as `= in <function> (<file>:<line>:<col>)`.
- Other places follow as `= <label>: <file>:<line>:<col>`.
- The hint (`= hint:`) gives the near name or the fix. Read it first.
- A `check` or `lint` finding points at the `play`, `say` or `paragraph` line that caused it.

How to fix problems:

1. Fix the first error first. A later error can come from it.
2. Text problems that do not stop the chapter (for example, an empty `say`) are all reported in one run.
3. `lonim validate` fails on an error. Warnings do not make it fail. `lonim check` and `lonim lint` fail on any finding, and a render fails while a warning remains.

With `--json`, `check`, `lint` and `validate` print the same diagnostics as data. Refer to [CLI](./cli.md#json-output).

## JS errors

The chapter or kit code failed in JavaScript. The diagnostic gives the chapter line.

### `E-JS-SYNTAX`

- Cause: the file does not parse.
- Fix: correct the syntax at the line. `tsc` gives the same place.

### `E-JS-IMPORT`

- Cause: a module does not export the imported name.
- Fix: a chapter imports only `m` and `defineChapter` from `@beff/lonim`. Other engine names are on `m`.

### `E-JS-REFERENCE`

- Cause: a name is not defined.
- Fix: engine names are on `m` (`m.Circle`), and kit names are on the kit object (`kit.BalanceSheet`).

### `E-JS-TYPE`

- Cause: a JS type error, for example a call of something that is not a function. A misspelled name is the usual cause. The hint names the near name.
- Fix: use the name in the hint.

<!-- snippet: packages/lonim-cli/src/fixtures/errors/misspelled-name.diagnostic.txt -->
```text
error[E-JS-TYPE]: m.Circel is not a function
  --> packages/lonim-cli/src/fixtures/errors/misspelled-name.ts:10:13
   |
10 |     c.add(m.Circel()); // oxlint-disable-line import/namespace
   |             ^
   = hint: did you mean m.Circle?
```

### `E-JS-RANGE`

- Cause: a JS range error, for example too much recursion or a loop that does not end.
- Fix: find the recursion at the line.

### `E-JS-ERROR`

- Cause: another JS error. An error in an updater or a check function also gives its own line.
- Fix: read the message at the line.

### `E-JS-THROW`

- Cause: the code threw a value that is not an `Error`.
- Fix: in kit code, use `m.fail(code, message)`. Refer to [Kits](./kits.md#domain-checks).

### `E-JS-ARGUMENT`

- Cause: an argument has the wrong type, a number is not finite, or an options object has an unknown or a missing key. The message names the function and the parameter.
- Fix: give the value that the message asks for.

<!-- snippet: packages/lonim-cli/src/fixtures/errors/not-finite.diagnostic.txt -->
```text
error[E-JS-ARGUMENT]: Circle: radius must be a finite number; got the number NaN
 --> packages/lonim-cli/src/fixtures/errors/not-finite.ts:9:13
  |
9 |     c.add(m.Circle({ radius: Number.NaN }));
  |             ^
```

### `E-JS-LATEX`

- Cause: the LaTeX of `m.MathTex` or `m.Tex` does not parse, or the TeX font has no glyph for a character. The message names the part.
- Fix: correct the LaTeX. Each argument and each `{{ … }}` group must parse alone. Refer to [API](./api.md#formulas).

<!-- snippet: packages/lonim-cli/src/fixtures/errors/bad-latex.diagnostic.txt -->
```text
error[E-JS-LATEX]: MathTex: part 2, "\frac{b}", does not parse: Missing argument for \frac
 --> packages/lonim-cli/src/fixtures/errors/bad-latex.ts:9:13
  |
9 |     c.add(m.MathTex("a^2", "+", "\\frac{b}"));
  |             ^
  = hint: each argument and each {{ }} group must be LaTeX that parses alone (MathJax with the TeX packages of docs/api.md); colour parts with setColorByTex
```

### `E-JS-ANIM-USED`

- Cause: an animation was played already, or it is in another animation.
- Fix: an animation plays one time. Make a new one for each `c.play`.

## Kit errors

The first three codes come from the engine helpers. The other codes come from the example kit. Your kit adds its own `E-KIT-*` codes with `m.fail`.

### `E-KIT-UNKNOWN-NAME`

- Cause: a component or a Mobject has no property with that name.
- Fix: use the name in the hint. The hint lists the names when no name is near.

### `E-KIT-OPTION`

- Cause: `m.options` got a value that is not an object, an unknown option, a value of another type than its default, or a number that is NaN or Infinity.
- Fix: use the option names and types of the component's options interface. The hint names the near option.

### `E-KIT-FAIL`

- Cause: `m.fail`, `m.options`, `m.component` or `c.warn` was called incorrectly, for example with a code that does not look like `E-KIT-SOMETHING` (`W-KIT-SOMETHING` for `c.warn`).
- Fix: correct the call in the kit.

### `E-KIT-UNKNOWN-BLOCK`

- Cause: `BalanceSheet.block` names a block that the sheet does not have.
- Fix: use a row name of the sheet, or `equity` or `shortfall`.

### `E-KIT-UNKNOWN-ROW`

- Cause: `BalanceSheet.span` names a row that the sheet does not have.
- Fix: use a row name of the sheet.

### `E-KIT-BLOCK-STYLE`

- Cause: an unknown block style, or `"hidden"` on a row that is not equity.
- Fix: use `solid`, `hole`, `wiped`, `outline` or `hidden`.

### `E-KIT-SIDE`

- Cause: a balance-sheet side that is not `"a"` or `"l"`.
- Fix: use `"a"` (assets) or `"l"` (liabilities).

### `E-KIT-ROWS`

- Cause: balance-sheet rows that are not an array of `row(...)`.
- Fix: make each row with `kit.row(name, value, color)`.

### `E-KIT-RECAP-COLUMNS`

- Cause: the `recap` column counts do not add up to the number of objects.
- Fix: make `columns` add up to the number of objects.

### `E-KIT-RECAP-TOO-MANY`

- Cause: more than three objects in `recap`, or more than two in a column.
- Fix: show a maximum of three core objects.

### `E-KIT-UNKNOWN-FILL`

- Cause: `Slot.contents` got an unknown fill kind.
- Fix: use `existing`, `new` or `cash`.

## Chapter errors

The rows of the chapter break a rule of the [chapter format](./chapters.md).

### `E-CHAPTER-DEFINE`

- Cause: a field of `defineChapter` is wrong, for example a `body` that is not a function.
- Fix: write `defineChapter({ heading, metaphor, body: (c) => { … } })`. To change the chapter modules of an older lonim, run `node scripts/codemods/define-chapter.ts <folder>` in a lonim checkout.

### `E-CHAPTER-NO-PARAGRAPH`

- Cause: the chapter has no `c.paragraph`, or a `say`, `todo` or `show` comes before the first one.
- Fix: start each paragraph with `c.paragraph()`.

### `E-CHAPTER-EMPTY-PARAGRAPH`

- Cause: a paragraph has no `c.say`.
- Fix: give each paragraph a minimum of one `c.say`, or delete it.

<!-- snippet: packages/lonim-cli/src/fixtures/errors/empty-paragraph.diagnostic.txt -->
```text
error[E-CHAPTER-EMPTY-PARAGRAPH]: the paragraph before has no c.say
 --> packages/lonim-cli/src/fixtures/errors/empty-paragraph.ts:7:7
  |
7 |     c.paragraph();
  |       ^
  = called at: packages/lonim-cli/src/fixtures/errors/empty-paragraph.ts:8:7
  = next paragraph: packages/lonim-cli/src/fixtures/errors/empty-paragraph.ts:8:7
  = hint: each paragraph is one narration cue: give it at least one c.say
```

### `E-CHAPTER-EMPTY-TEXT`

- Cause: an empty heading, `say` or note.
- Fix: write the words, or delete the row.

### `E-CHAPTER-SAY-LATEX`

- Cause: a `say` has LaTeX: a backslash command such as `\frac`, or math between `$` signs. The narration speaks `say` text as it is.
- Fix: write the math as words ("P at time t", "a over b"), and draw the formula with `m.MathTex`. Refer to [Narration](./narration.md#math).

### `E-CHAPTER-SAY-SPACES`

- Cause: a `say` starts or ends with spaces.
- Fix: remove the outer spaces. lonim joins the rows with one space.

### `E-CHAPTER-OVERRUN`

- Cause: the chapter plays longer than its narration.
- Fix: make the `runTime` and `wait` values shorter, or put fewer moves in the paragraph.

### `E-CHAPTER-REENTRANT`

- Cause: a chapter row was called from inside an updater or an animation function.
- Fix: call chapter rows only in the chapter body.

### `E-CHAPTER-TEXT-DEPENDS-ON-TIME`

- Cause: the render pass wrote other text than the text pass.
- Fix: do not use `c.time` or other changing values in a row.

## Project, narration and tool errors

### `E-NARRATION-STALE`

- Cause: the narration of a chapter does not match its text.
- Fix: run `lonim narrate`.

### `E-NARRATION-MISSING`

- Cause: the video has no narration for the chapter.
- Fix: run `lonim narrate`.

### `E-NARRATION-PARSE`

- Cause: `narration.meta.json` cannot be read, or the script has no speakable text.
- Fix: run `lonim narrate` again.

### `E-PROJECT-DEFINE`

- Cause: a field of `defineProject` is wrong, for example a chapter that does not come from `defineChapter`.
- Fix: list the default exports of the chapter modules in `chapters`, and give a `title`.

### `E-PROJECT-ENTRY`

- Cause: the default export of the entry module is not a list of `defineProject` values.
- Fix: write `export default [bank, twoColumns];` with the default exports of the project modules.

### `E-PROJECT-CHAPTER`

- Cause: the chapter number or name does not exist.
- Fix: use a chapter name or number that `lonim script` shows.

### `E-BUILD-<STEP>`

- Cause: `lonim build` stopped at that step: `TODO`, `NARRATE`, `CHECK`, `LINT` or `RENDER`.
- Fix: read the reason, which follows. Refer to [CLI](./cli.md#build).

### `E-RENDER`

- Cause: the drawing or the encoding of the frames failed.
- Fix: read the message. Make sure that ffmpeg is on the `PATH`.

### `E-CLI-CUES`

- Cause: the paragraph window of `lonim chapter --line N` is not in the chapter.
- Fix: give a line of the chapter file.

### `E-TOOL`

- Cause: another failure, for example a file that cannot be read or a tool that cannot start. The message gives the reason.
- Fix: read the message.

### `E-ENGINE-PANIC`

- Cause: an engine bug (a Rust panic), not a chapter error.
- Fix: report it with the chapter line.

## Check warnings

`lonim check` gives these warnings: the structure of the chapters and the timing of their moves. Style rules are kit warnings (`W-KIT-*`). Refer to [CLI](./cli.md#check).

### `W-CHECK-NO-METAPHOR`

- Cause: the `metaphor` of `defineChapter` is empty.
- Fix: name the one picture that the chapter is built on.

### `W-CHECK-NARRATION-STALE`

- Cause: the narration does not match the paragraphs, so the check uses an estimate. `validate` also skips `lint`.
- Fix: run `lonim narrate`.

### `W-CHECK-NO-MOVE`

- Cause: a paragraph has no `todo` or `show`.
- Fix: add a move. Each paragraph changes the picture.

### `W-CHECK-MOVE-GAP`

- Cause: a move starts less than 1.2 seconds after the move before it.
- Fix: join the moves, or put more words between them.

## Kit warnings

A kit reports a finding with `c.warn(code, message, at)`. `lonim check` and `lonim lint` print it. Refer to [Kits](./kits.md#editorial-rules). These codes come from the editorial rules of the example kit (`kit.paragraph`). Your kit adds its own `W-KIT-*` codes.

### `W-KIT-NO-MECHANISM`

- Cause: a paragraph has no mechanism.
- Fix: write what the viewer must understand, in one sentence.

### `W-KIT-NO-SOURCES`

- Cause: a paragraph has no sources.
- Fix: name its sources, or write `["recap"]`.

### `W-KIT-LONG-LABEL`

- Cause: a label has more than three words.
- Fix: use a shorter noun or an abbreviation.

### `W-KIT-LABEL-ECHO`

- Cause: a label repeats three consecutive words of the narration.
- Fix: label things, not claims.

### `W-KIT-SLIDE-PATTERN`

- Cause: a note uses slide words, for example "bullet", "caption", "pill" or "text appears".
- Fix: describe a change in the picture.

### `W-KIT-UNATTRIBUTED-DASHES`

- Cause: a note draws something dashed, and no label says whose view it is.
- Fix: add an attribution label, for example `"Smith's view"` or `"forecast"`.

### `W-KIT-NO-RECAP`

- Cause: the video does not end with a recap paragraph.
- Fix: end with a paragraph that has `sources: ["recap"]`.

## Lint warnings

`lonim lint` gives these warnings. It runs the chapters on the narration clock and examines each held still.

### `W-LINT-LATE`

- Cause: the code below a `say` starts more than 0.6 seconds after its first word.
- Fix: shorten the moves before it, or split the `say` row.

### `W-LINT-BRIEF`

- Cause: an object was readable for less than 1.5 seconds.
- Fix: keep it longer, or remove it.

### `W-LINT-SMALL`

- Cause: the canvas is too small.
- Fix: scale the diagram up.

### `W-LINT-LOW`

- Cause: the canvas is too low in the frame.
- Fix: move it up.

### `W-LINT-CROWDED`

- Cause: more than 8 labels are on screen.
- Fix: remove labels, or split the picture.

### `W-LINT-RAW-TEXT`

- Cause: text that was not made with `m.Text`.
- Fix: make all words on screen with `m.Text`.

### `W-LINT-LONG-LABEL`

- Cause: a label on screen has more than three words.
- Fix: use a shorter label.

### `W-LINT-ECHO`

- Cause: a label on screen repeats three consecutive narration words.
- Fix: label things, not claims.

### `W-LINT-TINY-TEXT`

- Cause: text that is too small to read.
- Fix: make the font size larger.

### `W-LINT-OFF-FRAME`

- Cause: text outside the frame.
- Fix: move it into the frame.

### `W-LINT-ARROW-CROSSES-TEXT`

- Cause: an arrow crosses text.
- Fix: move the arrow or the text.

### `W-LINT-LINE-CROSSES-TEXT`

- Cause: a line crosses text.
- Fix: move the line or the text. If the line strikes its words on purpose, mark it with `markStrike`.

### `W-LINT-ARROW-THROUGH-BOX`

- Cause: an arrow goes through a box.
- Fix: route the arrow around the box.

### `W-LINT-OVERLAP`

- Cause: two texts overlap.
- Fix: move one of them.

### `W-LINT-COMPONENT`

- Cause: a kit's `setCheck` rule fails on a held still, for example an unbalanced balance sheet.
- Fix: read the message of the kit. Refer to [Kits](./kits.md#domain-checks).

### `W-LINT-GHOST`

- Cause: an object stays at 5–60% opacity for more than 1 second.
- Fix: remove it, or mark it with `markDimOk`.

### `W-LINT-STRADDLE`

- Cause: a label partly overlaps a box that it does not name.
- Fix: move the label inside or outside the box.

### `W-LINT-DUPLICATE`

- Cause: one label text names two objects on a held still.
- Fix: give each object its own word.

### `W-LINT-LAYOUT`

- Cause: another layout finding.
- Fix: read the message.

## Guard

### `E-GUARD-REVISION`

- Cause: the chapter modules of the reference revision do not run with the installed packages, for example because the revision uses an older API of lonim or of the kit. The diagnostics after it give the reason.
- Fix: compare with a revision that uses the same API.

### `W-GUARD-TEXT-CHANGED`

- Cause: the spoken text of a paragraph is different from the reference revision, or no chapter of the reference revision has the chapter's heading.
- Fix: restore the words. A chapter author changes code, not words. Refer to [CLI](./cli.md#guard).
