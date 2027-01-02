# @beff/aula

## 0.64.1

## 0.64.0

### Minor Changes

- 8d893fa: Each of these mistakes in a video is now an error that says what to write.

  | What the author writes                                                                                                  | Before                             | Now                                                                   |
  | ----------------------------------------------------------------------------------------------------------------------- | ---------------------------------- | --------------------------------------------------------------------- |
  | `m.Image` with an animated PNG                                                                                          | The video showed the first picture | The error `asset-file`, as for an animated WebP                       |
  | `null` in an optional field of `aula.json`                                                                              | The same as no field               | The error `bad-aula-json`: write a value, or delete the field         |
  | `import { x } from "./x"`, with a file `x.ts`                                                                           | The file loaded                    | The error `import-missing`, which says to write `"./x.ts"`            |
  | A table with a wrong letter in `rowAlignments` or `colAlignments`, or with too few letters, `rowHeights` or `colWidths` | The cells used the default         | An error, as for `arrangeInGrid`. It names the letters                |
  | `transformMismatches` when only one object has parts with no match                                                      | The parts faded                    | They shrink to the centre of the picture or grow from it, as in Manim |
  | `fadeTransformMismatches` when only one object has parts with no match                                                  | The parts faded                    | An error, as in Manim: delete the option                              |

  These errors did not say what to write, and now they do: a letter of `arrangeInGrid`, a path of `aula.json` that is a folder, a colour name that `m.ManimColor` does not know, a layout of `m.Graph`, and a value of `--fps` or `--resolution`.

- aba4f6f: A word in capital letters that is a correct Roman number is the error `say-unclear`, with a line for each reading that aula knows: the number, the ordinal, a year from 1000 in English, the letters, and the word as it is. Two Roman numbers of one form (`V&VI`) are of the same kind. The English `I` is this error only directly after a word with a capital letter, with no pause between them.

  Each `say-unclear` with readings now also says how to give another reading.

  | The author writes                                       | Before                          | Now                          |
  | ------------------------------------------------------- | ------------------------------- | ---------------------------- |
  | `King George V ruled.`, `Malcolm X spoke.`, `vitamin C` | The voice said the letter       | The error, with its readings |
  | `século XIX`, `Chapter IV`, `World War II`              | The voice said the number       | The error, with its readings |
  | `World War I`, `Then I left.`                           | An error for the first one only | The error, with its readings |

- 187e9ca: Each of these things has one rule in aula, and it is the rule of Manim where Manim has one.

  | What                                                                                                                         | Before                                                                                                                                                 | Now                                                                                                                                                                                                    |
  | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
  | The hint of the rule `layout-contrast`, when a theme sets `minContrast: 7`                                                   | `use a colour with a contrast of 4.5:1 or more`                                                                                                        | `7:1 or more`                                                                                                                                                                                          |
  | The end of `m.Line` and `m.Arrow` at an object                                                                               | It could be outside the outline of the object                                                                                                          | It is at `getBoundaryPoint` of the object, as in Manim                                                                                                                                                 |
  | A vertex of `m.Graph` with a label                                                                                           | A dot that is smaller than `m.LabeledDot`                                                                                                              | An `m.LabeledDot`, as in Manim                                                                                                                                                                         |
  | `m.isClosed` of a list of points with a gap between 1e-8 and 1e-6                                                            | Open                                                                                                                                                   | Closed, as for a mobject in Manim                                                                                                                                                                      |
  | `isClosed` of a mobject with its own `toleranceForPointEquality`                                                             | It used 1e-6                                                                                                                                           | It uses the tolerance of the mobject, as `closePath` and Manim do                                                                                                                                      |
  | `getSubpaths`, `getVertexGroups`, `setPoints`, `alignPoints` and the boolean shapes, for two points that are almost the same | Different tolerances                                                                                                                                   | One test of two equal points, `considerPointsEquals` of Manim                                                                                                                                          |
  | `getAnchors`, `getPointsDefiningBoundary` and `getBoundaryPoint` of an object with one point                                 | No point, or `[0, 0]`                                                                                                                                  | That point, as in Manim                                                                                                                                                                                |
  | A third number in a point, for example `[1, 2, 3]`                                                                           | aula ignored it                                                                                                                                        | In an argument that goes to the engine, the error `bad-argument`. In the result of a point function, the error `api-error`. A point is two finite numbers                                              |
  | A dimension that is not 0 (x) or 1 (y), for example in `stretch`, `getCoord`, `replace` or `m.FadeTransform`                 | The error `mobject-bad-dim` or `bad-argument`, or the value of y                                                                                       | The error `bad-argument`. The code `mobject-bad-dim` does not exist                                                                                                                                    |
  | The code of an error of `arrangeInGrid`, for example for a wrong letter                                                      | `arrange-in-grid`                                                                                                                                      | `bad-argument`, as for a table                                                                                                                                                                         |
  | `s.play` with an animation that was already played                                                                           | The error `api-error`                                                                                                                                  | The error `animation-consumed`                                                                                                                                                                         |
  | `m.ManimBanner().create()`                                                                                                   | Each shape turned about the centre of its box                                                                                                          | It turns about its centre of mass, as in `m.SpiralIn` and in Manim                                                                                                                                     |
  | `cellAlignment` of a table that has only `rowAlignments` or only `colAlignments`                                             | The letters of `rowAlignments` replaced its y, and its x moved the entries. The letters of `colAlignments` replaced its x, and its y moved the entries | With `rowAlignments`, its x has no effect, and its y is added to the direction of the letter. With `colAlignments`, its y has no effect, and its x is added. This is what `arrangeInGrid` and Manim do |

- 7827797: In Portuguese, the comma is the mark of a decimal, and a point only separates groups of three digits. Each other Portuguese number with a point is the error `say-unclear`, and the message says what to write: `3,14` for the number, `3h14` for a time.

  **Before:** the voice said "três ponto cinco" for `3.5` and "três ponto catorze" for `3.14`.

  **Now:** the two are errors. In English and Spanish, `0.05` is also a time, as `1.05` is, so the author picks.

### Patch Changes

- 545c819: The captions, the titles and the paragraph slides have one line break, and the captions use the clock of the picture.

  - With no voice, a caption changes at the same time as the picture. **Before:** each word of a paragraph had the same length in the captions. **Now:** a long word and a comma are longer, as for the moves.
  - In a small player and on a paragraph slide, the last two lines of a text break at the best place where both fit: after a comma, a semicolon, a colon, a dash or the end of a sentence, then before a verb, then before a small word such as "of". The lines before them are full, as before. **Before:** `The / bright half of the Moon must face the Sun.` **Now:** `The bright half of the Moon / must face the Sun.` The number of lines is the same.
  - Each sign that can be before a number (`<`, `≤`, `>`, `≥`, `≈`, `~`, `±`, `+`, `−` and the hyphen) can also be before each price and each quantity: `≤$5` has the readings "at most five dollar" and "at most five dollars", and the Spanish `~20 €` is "cerca de veinte euros". **Before:** they were an error with no readings.
  - In English, `50¢` asks the author, as `$5` does: "fifty cent" (a 50¢ stamp) or "fifty cents". **Before:** the voice always said "fifty cents".

- 9c7a881: A `$` in a text of the narration is a part of a price, or the error says what to write. `aula speak --text` has the errors and the warnings of a heading.

  | The author writes                          | Before                                             | Now                                                                                       |
  | ------------------------------------------ | -------------------------------------------------- | ----------------------------------------------------------------------------------------- |
  | "$.50 for a share, and $.75 for a bond"    | The error `say-latex`, for LaTeX that is not there | `say-unclear` for "$.50" and for "$.75": write a price as words, for example "50 cents"   |
  | `$P_t$` in a `say`                         | `say-latex`                                        | `say-unclear`: write the words that the voice says, and draw the formula with `m.MathTex` |
  | `aula speak --text "Lee llegó tarde."`     | Spoken, with no message                            | The same warning `sound-unclear` as `aula check`, and spoken                              |
  | `aula speak --text` with two unclear parts | The error of the first one, with no sounds         | The error of each one, with the sounds to copy                                            |

- 2c51431: The commands, the tools of an agent and the pages of aula-cloud write a count, a length of time, the size of a file and an amount of memory with the same functions, so each kind of number has one form.

  | Number                              | Before                                                                                | Now                                                                                                                                                        |
  | ----------------------------------- | ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | A length of time                    | `1m 4s`, `64.0 s`, `1 min 4 s` or `1:04`                                              | `45 s`, `1 min 4 s` or `1 h 2 min 3 s`                                                                                                                     |
  | A count                             | `1000 files`, `100 000 curves`                                                        | `1,000 files`, `100,000 curves`                                                                                                                            |
  | The size of a file                  | `9.5 MB` or `9.9 MB` for the same file, because 1 MB was 1,000,000 or 1,048,576 bytes | `2 KB`, `1.2 MB` or `84 MB`. 1 MB is 1,000,000 bytes, and the size is rounded up. The limit of a picture (10 MB) and of a clip (50 MB) is a little smaller |
  | The size of a site or of the player | `312 kB`                                                                              | `320 KB`                                                                                                                                                   |
  | The size of a scene                 | `1 200 KB`                                                                            | `1.2 MB`                                                                                                                                                   |
  | An amount of memory                 | `8 GB`, `1.26 GB` or `4096 MB`                                                        | `8.0 GB`, `1.3 GB`                                                                                                                                         |
  | A zero in a tab of the web app      | `Drafts` in an organization, `Issues 0` in a project                                  | `Drafts 0`, `Issues 0`                                                                                                                                     |

  - A 4K export needs 7.0 GB of memory, and its error says this number. The error said 8 GB.
  - `count(number)` and `durationText(seconds, digits)` of `@beff/aula` write these two kinds of number in the message of your own rule.
  - `chapter.scene` of a rule has `limit`, the most that a scene can have. An object of `chapter.scene.lines` has `size`, the text of its `bytes`.

- 20e1a13: The step that writes a text as words and the model that reads its sounds use one function for a letter and its mark. The voices of aula use one function for the logarithm of one number.

  | What                                                                        | Before                                                                          | Now                                                                                                  |
  | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
  | A word that aula does not know, with `š` as two characters (`s` and U+030C) | No warning `sound-unclear`, because the model did not join these two characters | The warning `sound-unclear`                                                                          |
  | The logarithm of a number in the voices of aula                             | Two functions, with a different last bit for some numbers                       | `libm::logf`. The lengths of five measured sentences are the same, and their samples change a little |

## 0.63.0

### Minor Changes

- 98092ac: **A sentence ends only at the end of a `say`. Write each sentence in a `say` of its own, and each short word in full.**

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

  | Before                                  | Now                                                                                                        |
  | --------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
  | `say` with two sentences                | Two `say` items. A move starts with the `say` above it: put the `show` below the `say` with its first word |
  | `e.g.`, `etc.`, `Mr. Lee`, `No. 5`      | `for example`, `et cetera`, `Mister Lee`, `number 5`                                                       |
  | `U.S.`, `J. Smith`                      | `US`, `J Smith`                                                                                            |
  | `9:30 a.m.`                             | `9:30 am`                                                                                                  |
  | A title or a heading with two sentences | One sentence                                                                                               |

  To keep a short word in the captions, give its sounds: `${pronounce("Dr.", { ipa: "ˈdɒktə" })}`.

  In `@beff/aula-voice`, `speak` and `audio` take one sentence or a list of sentences:

  ```js
  // Before
  await voice.speak("It ends. Then it starts.");
  // Now
  await voice.speak(["It ends.", "Then it starts."]);
  ```

  The `word` of an `ipa` still counts from the first word of the whole text. `aula speak --text` and a narration URL of aula-cloud take one sentence.

- 8b17736: **The intro of a video can have a hook: a paragraph with a picture, 1 second after the title. `AulaIntro` makes it, and `intro` of a video in `aula.json` names its module.**

  **Before:** a video was its title card, and then chapter 1. The commands called chapter 0 `title`.

  **Now:** a video can name the module of its intro, beside its chapters:

  ```json
  "intro": "bank-runs/intro.ts",
  "chapters": ["bank-runs/a-bank-in-two-columns.ts"]
  ```

  ```ts
  import { AulaIntro, say, show } from "@beff/aula";
  import { paragraph } from "@beff/aula-method";

  export default AulaIntro({
    metaphor: "a bank with full shelves and a closed door.",
    ambientMotion: "breathe",
    timeline: () => [
      paragraph`a bank can close although it owns more than it owes.`({
        sources: ["notes/bank-runs/report.md"],
      }),
      say`A bank can own more than it owes, and still close in one day.`,
      show`the shelves are full, and the door closes``50%`((s) => {
        /* … */
      }),
    ],
  });
  ```

  - `AulaIntro` is a chapter with no `id` and no `heading`: its card shows the `title` of `aula.json`. Each command runs it as chapter 0: `aula check 0`, `aula timeline 0:14`, `aula preview <out> 0`.
  - The name of chapter 0 is `intro`, and no longer `title`: in the folders of `aula preview` and `aula speak`, and in the JSON. No other chapter can have the `id` `intro`.
  - With no `intro`, the video starts as before. The rule `no-intro` of the method then gives a warning for a video with more than one chapter. To turn it off, give `rules: { "no-intro": "off" }` in your theme.
  - `aula timeline` ends with `Length: 4 min 52 s (intro 15 s)`. In `--json`, `length` has `intro` in place of `titleCard`.
  - The snapshot of `aula check --snapshot` and the article, the slides, the transcript and the Markdown page have the hook under the title.
  - Scripts 9 of `RULES.md` says what a good hook is, and the text review of `REVIEW.md` checks it.

- 9b9f478: **A chapter card that nobody speaks now stays as long as the voice would need to say its text.**

  **Before:** each silent card had 1.4 seconds, for a heading of one word and for one of eight words.

  **Now:** a silent card has 0.8 seconds, in which it comes in, plus the predicted length of the speech of its text. The first word still comes 1.1 seconds after that. aula predicts the length with its own voice, for each narrator, and makes no sound.

  - `heading.end` of a card of a project has the new time.
  - A video with silent cards gets longer.

- 2cce537: A chapter title that is too wide for one line is now cut into two lines, with the rule that cuts the captions.

  **Before:** the card had each title on one line. "Una petición se convierte en un video" went from one side of the frame to the other, and a longer title got smaller.

  **Now:** a title that is wider than two thirds of the frame is in two lines, at the full size: "Una petición / se convierte en un video". The card of the intro does the same. A title that is too long for two lines gets smaller. A card of your own does not change.

  `m.chapterCard` takes the language as its last argument: `m.chapterCard(title, kicker, heading.theme, heading.language)`.

- db291f7: **A theme says which cards the narrator speaks: `speakTitle` and `speakHeadings` of `theme.narration`. The method turns the headings off.**

  **Before:** the narrator always read the title of the video and the heading of each chapter.

  **Now:** `speakTitle` and `speakHeadings` decide it. `m.theme` has `true` for both. `method` has `speakHeadings: false`: the card of a chapter shows its heading in silence. To hear the headings again, give `narration: { speakHeadings: true }` in your theme.

  - The first sentence of a chapter must be clear without its heading (Scripts 9 of the method). Read the script with `aula timeline --words`.
  - `aula timeline` says `(card, not spoken)` for a silent card, and it has a row for the title card. `--words` has a line `--- 2. Words become times (card, not spoken) ---` before each chapter.
  - The music rises under a silent card, and it is low again at the first word.
  - In each video, the silence after the title and at the end of a chapter is 1 second. Before, it was 1.7 seconds after the title and 2 or more at the end of a chapter. `paragraphPauseSeconds` of the last paragraph still sets the pause at the end of its chapter.

### Patch Changes

- 9992030: The declarations of `@beff/aula` do not have the type `EngineModules` any more, and not the two functions that used it. They were internal: no function that a video can call takes or gives them.
- 89b7f2f: Each error of `m.MarkupText` says what is wrong and what to write.

  **Before:** some errors had no hint, and two said another thing than the problem. `&nbsp;` gave "unknown entity &nbsp;" with no entity that aula takes. `<b><i>x</b></i>` gave "</b> closes no open <b>", with no word of the `<i>` that is still open. `<gradient to="#FF0000">` gave "the colour \"\" is not a hex colour".

  **Now:** the error of an entity lists `&lt; &gt; &amp; &quot; &apos;`, or says to write the character itself. The error of a closing tag names the tag that is still open, or says to open the tag first. A `<gradient>` without `from` or `to` gives "<gradient> has no attribute \"from\"", with the form to write.

## 0.62.1

## 0.62.0

### Minor Changes

- 2f8da5d: aula gives an error for a text or an option that it cannot use as you wrote it.

  **Before:** aula dropped or changed some of them with no message. `<span color=#FF0000>` had no colour, `slant: "italics"` was upright, a wrong name in `edgeConfig` had no effect, and `3:16` was always read as a time.

  **Now:** each one is an error that shows what you wrote and what to write.

  | You write                                                                         | What to do                                                                         |
  | --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
  | An attribute of `MarkupText` with no quotes, with a wrong name, or two times      | Write `<span foreground="#FF0000">`                                                |
  | A wrong word for an option with a fixed list of words, such as `slant: "italics"` | Write one of the words that the error lists                                        |
  | A name in the options of a `Graph` that is not one of its vertices or edges       | Correct the name. `"b,a"` is the edge `"a,b"` of a `Graph`, and not of a `DiGraph` |
  | A `layout` with no position for a vertex                                          | Give the position                                                                  |
  | A number of a `NumberLine` with more decimal places than its label                | Set `decimalNumberConfig.numDecimalPlaces`                                         |
  | `9:30` or `3:16` in a `say`                                                       | `9:30 am` (`9h30` in Portuguese and Spanish), or the words                         |
  | `V = abc` or `mc²` in a `say`                                                     | `V = a b c`, `m c²`, or the full name                                              |
  | `sentencePauseSeconds` or `paragraphPauseSeconds` below 0.35                      | 0.35 or more                                                                       |
  | `aula preview 0:14`                                                               | `aula preview 0`: the title card has no lines                                      |

### Patch Changes

- f41f0f2: The type `Diagnostic` has no field `source` now. It was always empty: a problem gives the place of its line in `location`.
- beddc36: `alignOnBorder` and `shiftOntoScreen` stop at the top of the band of the notice. **Before:** they moved an object to the bottom edge of the frame, and the notice of the video could cover it. **Now:** they use the same bottom edge as `toEdge` and `toCorner`.
- 0de45d9: The engine has each function one time, and the types of `@beff/aula` lose the records that no video can use.

  **Before:** the engine had a second function for some work that another one does, for example for the left edge of an object. The types of `@beff/aula` also had the timeline of a whole video, which only the tests of aula made.

  **Now:** these types are gone: `TimedVideo`, `VideoChapter`, `VideoCue`, `VideoClip`, `CaptionWord`, `SceneParts` and `SceneData`. `CaptionBlock` has no `from` and no `to`. All that a video calls stays: `getLeft`, `scale`, `rotate`, `Uncreate` and the others. The pictures, the sound and the files of a video do not change.

- ead3361: The types of `@beff/aula` have only what an author calls.

  **Before:** they also had the functions with which the `aula` program loads, checks and draws a video. A video could import them, but only the program can use them.

  **Now:** these 22 values are gone: `isAulaChapter`, `noticeText`, `resolveChapters`, `resolveVideo`, `invalidDrawing`, `isAulaDrawing`, `checkChapter`, `checkFonts`, `checkLexicon`, `readChapter`, `renderChapter`, `renderScene`, `traceScene`, `exampleCards`, `renderDrawing`, `withProjectFonts`, `videoRun`, `projectFindings`, `playlistFindings`, `rulesOf`, `themePartProblems` and `badPart`.

  All the types stay. These values stay too: `m`, `AulaChapter`, `AulaDrawing`, `embed`, `paragraph`, `pronounce`, `say`, `show`, `tagText`, `endsSentence`, `matchesGlob`, `TRACKS` and `NOTICE_BAND_SHARE`.

- 2f7dc8d: The README says which functions a video cannot import, and which work only the `aula` program does.

## 0.61.0

### Minor Changes

- e4a7103: A word of the narration that no rule of aula reads is an error of `aula check`.

  **Before:** a word such as `[sic]`, `Ca2+` or `24/7` gave a note (`unread`) or nothing, and the voice said only its letters and its numbers. The video spoke `I met [Dr. Lee] there.` as two sentences, with a pause in the name.

  **Now:** `aula check` gives the error `say-unread` for each such word, at the line of its `say`, also in the title and the headings: `say: no rule of aula reads "[Dr."`. `aula speak --text` gives the same error. Write the words that the narrator says. For one word with no square bracket, `pronounce` with its sounds keeps it in the captions. The note `unread` is gone.

### Patch Changes

- de7e08d: A group in itself, or nested too deep from the inside, is an error at your line.

  **Before:** `a.add(a)`, or `inner.add(outer)` when `outer` has `inner`, stopped `aula check` with a crash and no line. A group that grew from the inside, or by `become`, went over the 500 levels with no error. `m.VGroup(d, d)` had the object two times.

  **Now:** `this VGroup cannot be added to itself` and `this VGroup is inside the VGroup that you add to it` (`group-cycle`), with the fix `a.copy()`. The limit of 500 levels counts all levels, also those outside the group. An object is in a group one time, at its last place, as in Manim.

  The reference of `@beff/aula-method` also says "cycle" for files that name each other.

- a3f5d19: Options of `Succession`, of the Transform animations, of `NumberLine` and of `Graph` that did nothing now work, as in Manim.

  **Before:** The code took these options with no error, and the picture did not change.

  **Now:**

  | Call                                                                   | Option                                                                           |
  | ---------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
  | `Succession`, `Blink`, `AddTextWordByWord`, `Circumscribe` with a fade | `lagRatio`                                                                       |
  | `Rotate`                                                               | `lagRatio`, `pathArc`, `pathFunc`                                                |
  | `TransformMatchingTex`, `TransformMatchingShapes`                      | `lagRatio`, `pathFunc`, `pathArcCenters`                                         |
  | `TransformAnimations`                                                  | `lagRatio`, `pathArc`, `pathFunc`, `pathArcCenters`                              |
  | `NumberLine` and `Axes` with `includeNumbers`                          | each option of `decimalNumberConfig`, for example `unit` and `color`             |
  | `addVertices`, `addEdges`                                              | the options of `vertexConfig` and `edgeConfig` for all the new vertices or edges |

  When a Transform animation has `pathFunc` and `pathArcCenters`, `pathFunc` places the points.

## 0.60.0

### Patch Changes

- 380e586: A count or a step that is wrong is an error at your line, before the engine makes the curves.

  **Before:** `m.Arc`, `m.RegularPolygon`, `m.Star` and `m.DashedVMobject` had no limit of 100 000 curves. A count of -1 became 4 294 967 295 and stopped the engine, and 2.5 became 2. A `tRange` with a step of 0 did not end.

  **Now:** A count of the author is a whole number up to 100 000, and the step of a range is more than 0 and gives at most 100 000 values. The error names the call and the argument: `RegularPolygon: n must be a whole number >= 3; got the number 2.5`.

  A path of many curves also keeps its shape when it gets more curves. Before, `insertNCurves(40000)` on a line of 60 000 curves cut off the last 28% of the line.

- 279f394: An error names its file from the current folder, also with `--project <folder>`.

  Before: with `aula check --project lesson`, an error in a thumbnail had no folder, and an unknown rule in the theme of a video had the folder two times.

  ```text
  x/thumbnail.ts
  lesson/lesson/x/theme.ts
  ```

  Now: each file has its folder one time.

  ```text
  lesson/x/thumbnail.ts
  lesson/x/theme.ts
  ```

  `build.json` of `aula build-cloud` had the same two errors.

- ccf0e31: Each number that a video gives to the engine must be finite.

  **Before:** `NaN` or `Infinity` passed `aula check` in many calls, such as `m.ArcPolygon`, `m.SurroundingRectangle`, `applyMatrix` and `m.ValueTracker`. The object had a wrong place, or did not show.

  **Now:** It is an error at your line, with the call and the argument: `ValueTracker: value must be a finite number; got the number NaN`. A function that gives such a number back to `applyFunction` is an error too. `plot` continues to leave out a place where your function has no value.

  With `colorscale`, `plot` now also gives each curve its own colour when the function has no value at some places. Before, the colours after such a place were those of other curves.

- c0260cb: **Before:** the Spanish voice of aula was Dora (`aula/dora-es`), at 24 kHz.

  **Now:** it is Jorge (`aula/jorge`), at 48 kHz. He learned from the same speaker as George, and he knows the meaning of the words. This is an early version of his voice. If a Spanish video names `aula/dora-es` in its theme, write `aula/jorge`. aula makes the Spanish speech again one time. His voice file has 38.8 MB; that of Dora has 26 MB.

- 3efe294: An option that neither Manim nor aula has is a type error at your line.

  **Before:** `m` accepted such an option and ignored it: `vertexConfig: { colour: "#f00" }` of a graph, `width` of a `StealthTip`, `tipShape` of a `LabeledLine`, `includeSign` for the texts of a `Table`, or `runTime` in the options of `ChangeSpeed`. `aula check` passed, and the picture did not change.

  **Now:** `aula check` gives a type error for each of them. A key of `vertexConfig` that is not an option and not a vertex of the graph is an error too. `elementToMobjectConfig` takes the options of the entries of that table, or of any entry when you give `elementToMobject`.

- 7d12cc2: Counts that the engine multiplies have a limit for their product: 100 000 for things that it makes, such as the cells of a grid. The steps of `StreamLines` have the limit 5 000 000, and the pairs of vertices of the `spring` layout 50 000 000.

  **Before:** Each count had a limit, but not the product. `m.StreamLines` with two ranges of 90 000 values did not end, and `arrangeInGrid({ rows: 2 ** 30 })` stopped the engine with "an engine bug, not a chapter error".

  **Now:** The call gives an error at your line, before the work: `Mobject.arrangeInGrid: rows × cols is 65 536 × 65 536 = 4 294 967 296; the limit is 100 000`. The same is true for `ArrowVectorField`, `StreamLines`, the `spring` layout of `m.Graph`, `thickDiagonal`, `repeat`, and the tabs of `m.Text` and `m.Code`.

## 0.59.0

### Minor Changes

- 5342651: `AulaDrawing` replaces `AulaThumbnail` and the plain function of `aula draw`. A thumbnail and the code of `aula draw` have one form, so a thumbnail file goes into `aula draw` with no change.

  Change your files:

  - In each module that `thumbnail` of `aula.json` names, write `AulaDrawing` in place of `AulaThumbnail`, in the import and in the call.
  - In each file that you give to `aula draw`, for example `asset-examples.ts`, put the function in `AulaDrawing`:

  ```ts
  import { AulaDrawing, m } from "@beff/aula";

  export default AulaDrawing((theme) =>
    m.Circle({ color: theme.picture.accent })
  );
  ```

  The function of `aula draw` now gets the theme of the project. `drawing-invalid` is the one error of a wrong drawing: it replaces `thumbnail-invalid`, and `bad-module` for the default export of a thumbnail.

### Patch Changes

- 78f7ec1: `@beff/aula` no longer exports the types `RunProject`, `RunVideo`, `SoundList` and `SoundFile`. They are data that the `aula` program gives to its own JavaScript and to its own pages, and no function of `@beff/aula` takes or returns them.

## 0.58.1

## 0.58.0

### Minor Changes

- 3d1a9ea: The `id` of a video is only a local reference for the work on its files. aula-cloud finds a video again only by its `linkId`, and a publish deletes the `linkId`s that the project does not use.

  **Before:** the link of a video used the `linkId` of `aula.json`, but the issues used the `id`. A video with a new `id` lost its issues, and a new video with an old `id` got the issues of another video. A `linkId` that a build used one time belonged to its project forever.

  **Now:** a video with a new `id` and the same `linkId` keeps its link and its issues. A video with a new `linkId` is another video: the issues do not go to it, and the tab **Issues** says that their video is gone. A publish deletes each `linkId` that is not in the new version and not in the newest build that passed of an open draft. Another project of the organization can then use it.

  aula-cloud also adds a new version to an open draft by itself when the version changed only the `id` of a video that the draft did not change. It does not do so when the version changed a `linkId`.

  The MCP tools and the web app use the `linkId` too:

  | Part                                 | Before                                          | Now                                                                                                                                                                                    |
  | ------------------------------------ | ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | The tool `export`                    | Takes `address`, `video` (an `id`) and `commit` | Takes `link`, the link of the video that `project` or `draft` gives. The link of a published video gives the published version, and the link of a video of a draft gives that revision |
  | The tool `issues`                    | Gives the `id` of the video in `video`          | Gives its `linkId`: find the video in `aula.json` by it                                                                                                                                |
  | The page of the changes of one video | Its URL has the `id`                            | Its URL has the `linkId`. So a removed video and an added video with the same `id` each have a page                                                                                    |

  On a site of `aula build`, a video with a new `id` has a new URL in the next build, and the old URL opens nothing.

  When you update the server: the first start writes the `linkId` of each issue in the database, from the build that the person watched. It reads the bucket for this. An issue whose build is not there stays, and the tab **Issues** says that its video is gone. The log names each one. Stop the old servers before you start the new ones: the old ones cannot read the issues after the update.

- 4f9ab8d: The field `id` of a video in `aula.json` is now `localId`.

  **Before:**

  ```json
  {
    "id": "first-week",
    "linkId": "3q2-7wAAECk0NTY3ODkxMg",
    "title": "The First Week"
  }
  ```

  **Now:**

  ```json
  {
    "localId": "first-week",
    "linkId": "3q2-7wAAECk0NTY3ODkxMg",
    "title": "The First Week"
  }
  ```

  The `localId` is a local reference for the work on the files. The stable reference to a video is its `linkId`.

  When you update a project: change `id` to `localId` in each video of `aula.json`. A playlist keeps its `id`. Until then, each command says `unknown field id` with the line, and shows the new form. The option `--video` has the same values.

  The other places with the new name:

  - `aula check --json`: the field `video` of a finding and of a note is `localId`.
  - `aula timeline --json`: the field `name` of the video is `localId`.
  - A rule of a theme: `VideoFacts.id` is `VideoFacts.localId`.
  - The MCP tools `project` and `draft` say `localId`. The tool `warnings` keeps the field `video`, which has the `localId`.

  When you update the server: the old builds, their links and their pages stay the same. An open draft whose `aula.json` still has `id` does not get a new version by itself: change the field in the draft.

### Patch Changes

- f2a53a2: A reading of a word is its exact sounds in the International Phonetic Alphabet (IPA), and each speech server gets them.

  **Before:** you corrected how a voice says a word with another spelling: `pronounce("nginx", { say: "engine x" })`. Some sounds and stresses have no spelling. A speech server got only a text, with that spelling in it.

  **Now:** you write the sounds: `pronounce("nginx", { ipa: "ˈɛndʒɪn ˈɛks" })`, and the same in `theme.narration.lexicon`. `{ say }` is an error. `aula check` gives an error for a sound that the language does not have. The page Narration of the method has the sounds of each language.

  `POST /speech` has the new list `ipa`: the place of each word with exact sounds, and its sounds. The words come from the author and from the lexicon of aula. The text keeps the normal spelling. **A speech server must read `ipa`.** The name of a kept sentence includes `ipa`, so aula and aula-cloud make each sentence again one time, and a server that costs money takes the money again.

  The `'s` directly after a word of `pronounce` is spoken too: before, the voice left it out.

- 6800660: The focus of the camera changes with a softer curve and has a weaker blur. When the play has no `rateFunc`, a change of the focus follows `easeInOutSine` (before: `smooth`). This is for `s.camera.autoFocus`, `s.camera.focus.animate` and `m.Restore(s.camera.focus)`. The start value of `blur` is 0.35 (before: 0.5).
- bbf1349: `aula speak` writes the sentences of a video, or of a phrase, as sound files, and `aula music` lists the music and mixes a file of each track. Both write a page that plays the files.

  **Before:** the only way to hear a voice, a sentence or a music track was a video.

  **Now:** an agent makes the sounds, and a person listens and chooses.

  ```sh
  aula speak ../speech --video banks 2:131                # one sentence of a video
  aula speak ../speech --text "A bank owes deposits."     # a phrase, with no video
  aula music                                              # the tracks, and what each one is good for
  aula music ../music --seed banks                        # a mix of each track
  ```

  A sentence has the sound of the final video and stays in the asset cache: `aula export` does not make it, or pay for it, again. The page **Narration** of aula-cloud has the button **Ask your agent**, with the texts to give to an agent.

- 68d3613: `aula speak` keeps the sounds that are made, and a finding of a picture does not stop it.

  **Before:** an `embed` or a `show` with an error stopped the command. One chapter with an error stopped all the chapters. When the speech server refused one sentence, the command wrote no file, although the other sentences were spoken and paid.

  **Now:** the command speaks each chapter whose text can be read. An error of the text stops only its chapter. The sentences that are spoken get their files and their page. Then the command prints the errors, and the exit code is 1. After a type error, `speak`, `export` and `build` say what the new sentences cost.

  An error of a `show` or of an `embed` does not stop the read of the chapter: `aula check` gives all the errors of these items at one time.

  With `--isolation sandbox`, the error of a path outside the current folder says which folder the command can use, and how to go on.

## 0.57.2

## 0.57.1

### Patch Changes

- 7e14871: **A `show` with no function is the error `show-open-move` of `aula check`, `aula build` and `aula build-cloud`.** Before, only `aula export` gave this error, and the other commands counted the open moves and passed. So an unfinished video cannot be published on aula-cloud: its build fails. Give the `show` its move, or make it a hold with `(() => {})`. `aula timeline` and `aula preview` work with open moves, and count them. The count line of `aula check` and its `--json` have no number of open moves: they are in the errors.
- 9b6af4b: `aula export` makes a video of 1920×1080 pixels when you give no `--resolution`: the same size as aula-cloud. The check `picture-too-large` measures a picture at this size.

  `aula export --captions picture` always draws the captions in the picture, also when the theme has `captions.on: false`. aula-cloud does the same for a download with the captions in the picture.

## 0.57.0

### Patch Changes

- a53cc76: `limit-scene` is an error for each scene over 1 MB after gzip: also for a thumbnail, at its `AulaThumbnail` call, and for `aula draw`. `shuffle` gives the same order in each thumbnail, so two videos with the same thumbnail share one file. `renderScene` takes the fonts and the ink of `project`, and throws an error for a scene over the limit. `walkChapter` and the option `drawOnly` of `renderChapter` are gone.
- a33e98a: A thumbnail and `aula draw` show an object with a negative z-index, as a chapter does: `setZIndex(-1)` puts it behind the other objects and over the background. `renderScene` and `traceScene` take the background as their second argument.

## 0.56.2

## 0.56.1

## 0.56.0

### Minor Changes

- 0760314: The clip of an `embed` is drawn below screen space. The notice and each object of `s.addFixedInFrameMobjects`, such as a logo, stay over the clip in the player, in the MP4 file of `aula export` and in the stills of `aula preview`. While a clip with a picture shows, no part of the world shows, also not in the notice band.

### Patch Changes

- 13b029b: An error of the theme of a playlist shows and counts one time in `aula check` and `aula build`, and its line names each video that was not checked. In `aula check --json` this error has no `video`. An unknown rule id, or a wrong option of a rule, in a theme shows at the file of the theme, not at the title of the video in `aula.json`. A wrong field of a theme names the file one time and gives its fix.
- 314605a: The code that draws a frame has one type for the world and one for screen space, so an effect cannot go over a logo or the notice. No picture changes.

## 0.55.1

## 0.55.0

### Minor Changes

- a5518e0: The rules `project-layout` and `project-import` are gone. A theme that sets one of them must remove the line. `aula.json` names the files of each video, and the error `import-outside` stops an import that leaves the project. The method still recommends one folder for each video.

  - `@beff/aula-method` no longer has `projectLayout` and `projectImport`.
  - `ProjectFacts`, the argument of the hook `project` of a rule, has only `files`. `themes`, `modules`, `videos` and `imports` are gone, with the types `ProjectModule`, `ProjectVideo` and `ProjectImport`.

### Patch Changes

- 8751eb8: The fade at the end of a chapter hides only the picture of the chapter. The notice and the logos (`s.addFixedInFrameMobjects`) stay on the screen. Before, they faded too, and they came back in one frame at the start of the next chapter.
- 10c2c7d: The memory for the drawing commands of a frame has room for the fade at the end of a chapter from the start. Before, it could grow one time in the fade.

## 0.54.0

### Minor Changes

- c91b75e: The start value of `blur` in `s.camera.focus` is 0.5, from 0 to 1. A change of the focus takes 1.5 seconds when the play has no `runTime`. This is for `s.camera.autoFocus`, `s.camera.focus.animate` and `m.Restore(s.camera.focus)`.
- 43712ab: **Breaking change:** the chapter field `camera` is now `ambientMotion`, and each chapter must change it.

  ```ts
  export default AulaChapter({
    id,
    heading,
    metaphor,
    ambientMotion: "breathe",
    timeline,
  });
  ```

  - The values `"breathe"`, `"drift"` and `"off"` and the picture do not change.
  - The type `CameraMode` is now `AmbientMotion`.
  - The errors `chapter-no-camera` and `chapter-bad-camera` are now `chapter-no-ambient-motion` and `chapter-bad-ambient-motion`.
  - `aula timeline` writes `Ambient motion:` in place of `Camera:`, and the field `camera` of a chapter in the JSON of `aula check` is `ambientMotion`.

- b42bb42: A chapter can move the camera to a part of the picture, with the names of Manim. Before, a chapter had only the slow motion of the whole picture.

  ```ts
  s.play(s.camera.autoZoom([valve], { margin: 1 }));
  s.play(s.camera.frame.animate.moveTo(pump));
  s.play(m.Restore(s.camera.frame));
  ```

  - `s.camera.frame` is the part of the scene that the screen shows. It is only set: it has `moveTo`, `shift`, `scale`, `set({ width })`, `animate` and updaters, and no call that reads it.
  - The rules `layout-tiny`, `layout-frame`, `notice-overlap` and `caption-overlap` read the size and the place of a text on the screen. A text has one finding for each view of the camera.
  - The facts of a rule have `stage.camera.frame`, `screenBox` and `screenFontSize`.

- da03b5b: The title of a chapter no longer stays on the picture. The chapter card has a new look: "Chapter 2" is above the title, in the language of the project ("Capítulo 2"), and there is no line below it. The card fades out before the first word of the chapter. Before, the title moved to the top left, got the number "02 / 05" and stayed to the end of the chapter.

  - `m.dockedHeading`, `m.NUMBER_GAP`, `heading.chrome` and the theme values `docked`, `dockedSize` and `numberSize` are gone. The colour and the size of the notice are `noticeColor` and `noticeSize`.
  - `s.addFixedInFrameMobjects(logo)` puts an object in screen space: the ambient motion does not move it, and `s.fadeAll` leaves it. Use it in place of `heading.chrome`.
  - `Heading` has the field `language`.
  - `layout-frame` has no rule for the title: the safe area is the same on the four sides.
  - A fact of the stage has `fixedInFrame` in place of `chrome`.

- 3afe9a2: `@beff/aula` exports all its types.

  **Before:** the package exported only the types of a list, and it removed some members from its declarations. When a kit used another type, `tsc --declaration` stopped with `error TS2883: … cannot be named without a reference to 'Mobject'`.

  **Now:** each type is an export, also `Mobject`, `Animation` and `Scene`, and a kit can make its `.d.ts` files. The values do not change: `m`, `AulaChapter`, `AulaThumbnail` and the other functions. `new` of a mobject or of a scene stays a type error.

- ab84238: A shape that code draws again (`m.alwaysRedraw`, `addUpdater`) moves smoothly on a screen of any rate. `aula build` runs the function 240 times each second and not 60. The scene keeps the shapes that the movement needs, each at most 0.1 pixels from the shape that the code drew. Before, the scene kept one shape for each 1/60 second.

  - An arrow or a label that follows a straight move takes two shapes in the scene, for a move of any length.
  - A curve that changes for 8 seconds takes about a quarter of the bytes. A curve that changes a lot in 2 seconds takes about 30% more.
  - A play with such a function takes more time to build.
  - The hint of `limit-scene` and `heavy-object` for such a curve names the step of the plot, as `xRange: [0, 6, 0.05]`.

- 16881b6: The theme of a kit is in the `theme.ts` of the project, one time for all the videos. A video imports no theme. It gives only what it changes, in a theme file of its own.

  ```ts
  // theme.ts
  import { m } from "@beff/aula";
  import { method } from "@beff/aula-method";
  import { theme } from "./shared/my-kit/index.ts";

  export default m.mergeTheme(method, theme);
  ```

  The notice of a theme (`theme.picture.notice`) is a string or `false`: the form `{ text: "Draft" }` is an error.

- b32fa04: The last picture of a chapter fades out, in place of a jump to the next chapter. The fade takes the last 0.5 seconds of the silence at the end of the chapter, so the video does not get longer. The notice of the video stays. The last chapter of a video keeps its picture. The slides, the article and the stills of `aula preview` show the full picture.
- e2da1e0: The link of a published video comes from `aula.json`: each video has the field `linkId`, 22 random characters. On aula-cloud, `/<org>/v/<link id>` and `/<org>/embed/<link id>` open the published video with this `linkId`.

  - When `aula.json` has `cloud`, `aula check` requires the field. The fix has a new value to copy. A wrong form, and two videos with one `linkId`, are errors too.
  - The link stays the same when the `id`, the title or the folder of the video changes. A video with a new `linkId` has a new link, and the old link opens nothing. The page of a draft says when it changes a link.
  - In an organization, the first project with a build that passed owns its `linkId`s, also when nobody publishes it. A build with the `linkId` of another project of the organization fails, for example the first build of a copied project. Its error gives a new one for each video.
  - The table `link_ids` replaces `video_keys`: start aula-cloud with a new database.

- 623e29f: New: `m.Loop(animation)` makes an object that plays an animation again and again while it is on the screen: a wheel that turns, dots that go along a pipe, a moon that goes around a planet. The object can be added, put in a group, moved, scaled, turned and faded, and its motion continues. The saved scene has one round of the motion as formulas, so the size of the scene does not depend on how long the loop shows. "Motion that repeats or follows" of `reference/chapters.md` has the examples and the errors.
- bf9c684: An updater gets its object and no `dt`: `addUpdater((object) => …)`. For a motion that repeats, use `m.Loop(animation)`. For a motion that ends, use an animation in `s.play`. A move can now read, change and fade each object that has an updater, so the error `real-clock-change` goes.

  These names go from `m`: `alwaysShift`, `alwaysRotate`, `turnAnimationIntoUpdater`, `cycleAnimation`, `AnimatedBoundary`, `TracedPath({ dissipatingTime })`, `StreamLines.startAnimation`, `StreamLines.endAnimation`, the nudge updaters of `VectorField`, `ChangeSpeed.addUpdater`, `ChangeSpeed({ affectsSpeedUpdaters })`, `getTimeBasedUpdaters`, `hasTimeBasedUpdater`, `s.addUpdater`, `s.removeUpdater`, `s.updateSelf`, `s.shouldUpdateMobjects` and the option `clock` of `addUpdater`. `update` and `updateMobjects` have no `dt` argument.

- 47c9679: The voices of Phonon no longer run in the browser and in the `aula` program. aula speaks one voice for each language: `aula/george` (English), `aula/dora-pt` (Brazilian Portuguese) and `aula/dora-es` (Spanish).

  What an author loses:

  - `aula export` and `aula build --prebuilt` do not speak the 25 English `phonon/<speaker>` voices: they give the error `voice-not-live`. An aula-cloud install speaks them when its speech server has them.
  - The 12 Portuguese and 25 Spanish `phonon/<speaker>` voices are gone, with their CC BY-NC notice on the frames, in the pages and in the MP4 file.
  - `aula export --voice` and `bundle.voices` of `aula.json` are gone.

  What a viewer loses:

  - The player of a plain `aula build` has no choice of a narrator. It speaks with the voice of the language, also when the video names another one. A prebuilt player with two or more prebuilt voices keeps its **Narrator** row.

  The player needs no cross-origin isolation: a site has no service worker, its first visit loads one time, and it plays in a frame of another site.

- 7f08078: Each type of `@beff/aula` has one name. The names of `m` do not change.

  **Before:** some types had a second name in the package, for example `RawMobject` for the engine's `Mobject`.

  **Now:** a type has the same name in the engine and in the package:

  - `RawMobject`, `RawAnimation`, `RawTracker` and `RawChapter` are `MobjectHandle`, `AnimationHandle`, `TrackerHandle` and `ChapterHandle`.
  - `ScriptChapterText` and `ScriptParagraphText` are `SpokenChapter` and `SpokenParagraph`. `ScriptSayPart` is `SayPart`.
  - `Video` and `Playlist` of the site list are `SiteListVideo` and `SiteListPlaylist`.
  - `ArrangeInGridOptions`, `ShapeStyle` and `AngleShapeOptions` are `GridOptions`, `StyleOptions` and `AngleOptions`, their names in `m`.
  - The settings that the engine takes for these three are `GridSettings`, `ShapeStyle` and `AngleSettings`.

- 256cb8a: A paragraph can have its own pause: `paragraphPauseSeconds`, beside `sources`. It has the same name, limits and error as the setting of the theme, and that paragraph uses it in place of the value of the theme.

  ```ts
  paragraph`the bank owes more than it holds.`({
    sources: [REPORT],
    paragraphPauseSeconds: 5,
  });
  ```

- 16881b6: A folder with an `aula.json` is called a project in each command, error, type and text. "Repository" now means only a git repository.

  | Place                              | Before                                                                                         | Now                                                                             |
  | ---------------------------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
  | The option of the commands         | `--repository <folder>`                                                                        | `--project <folder>`                                                            |
  | The rules of the method            | `repository-layout`, `repository-import`                                                       | `project-layout`, `project-import`                                              |
  | The exports of `@beff/aula-method` | `repositoryLayout`, `repositoryImport`                                                         | `projectLayout`, `projectImport`                                                |
  | The hook of a rule                 | `repository`                                                                                   | `project`                                                                       |
  | The types of the hook              | `RepositoryFacts`, `RepositoryFile`, `RepositoryModule`, `RepositoryVideo`, `RepositoryImport` | `ProjectFacts`, `ProjectFile`, `ProjectModule`, `ProjectVideo`, `ProjectImport` |
  | A field of `VideoInputs`           | `repositoryTheme`                                                                              | `projectTheme`                                                                  |
  | A function of `@beff/aula`         | `repositoryFindings`                                                                           | `projectFindings`                                                               |

  In your project, change the option, the names of the rules in `theme.ts` and the hook of your own rules.

- 08428fd: `@beff/aula` no longer exports the list of the voices and of the music of aula: `catalogVoice`, `catalogLanguage`, and the types `NarrationCatalog`, `LanguageInfo`, `LanguageFiles`, `Voice`, `Gender`, `MusicTrack`, `MusicInstrument`, `BedMix` and `BedDucks`. A video could not get the list that these functions read.

  A command that needs a voice which the speech server does not have gives one error.

  **Before:** `aula export` gave `wrong-argument`, and `aula build --prebuilt` gave `voice-not-on-cloud`, which said that aula-cloud does not make the voice.

  **Now:** each of them, and `aula build-cloud`, gives `voice-not-on-server`. It names the video and the voice, and gives the list of the voices.

  When a file of a voice does not download, the error always says to check the network.

- 9465828: `aula check` and `aula timeline` say where an object outside the safe area is, and how far to move it. The warnings of the edges, of the notice band and of the caption band give the box of the object and the move that corrects it, in scene units:

  ```text
  229:13 warning[layout-frame]: out of the safe area: a Dot (x -1.59 to -1.37, y 3.74 to 3.96); move it 0.04 down
  ```

  An object that is too large for a move to correct has "make it smaller" in place of the move.

- 4f346b9: The scene of a chapter has the largest size at which each picture shows, so the player does not search the whole chapter for it at each load and at each larger size. The player loads the clips of the `embed` items with their chapter, not when they start to show. A run of `renderChapter` with `scene: false` gives no scene: `aula check` uses it.
- 5364890: A reading of a word is only `{ say: "…" }`, in the video lexicon and in `pronounce`: write the word as it sounds, in words, and each voice says this text. `phonemes`, the type `FamilyPhonemes` and the command `aula tokens` are gone.

  ```ts
  lexicon: {
    nginx: {
      say: "engine x";
    }
  }
  say`The file is 4 ${pronounce("GB", { say: "gigabytes" })}.`;
  ```

  The notes `unknown` and `unsure` of `aula check` name the word and show no phonemes, and in the JSON they have no `reading`. The note `reader` and the errors `lexicon-symbols`, `lexicon-no-phonemes` and `pronounce-symbols` are gone. A reading with no spoken words is `lexicon-empty-reading` or `pronounce-empty`.

- f7dcd40: Each time in the file of a scene is in seconds: the length, the start and the stop of each shape, the start of each part of a shape, the keys of the ambient motion and the start of each clock. Before, these times were counts of 1/60 second. The file no longer has a frame rate.

  When a round of `m.Loop` ends exactly at the time of a picture, the picture shows the start of the next round. Before, a rounding error decided between the end and the start.

- 43712ab: The ambient motion `"push-in"` is removed, and the two that move the picture of a chapter are slower. A viewer no longer sees the movement.

  - `"breathe"` makes the picture 2 % larger and back in 48 seconds (it was 32).
  - `"drift"` moves the picture 0.11 units to each side in 128 seconds (it was 64).
  - `"off"` does not change.
  - The safe area is a little larger: x from −6.97 to 6.97, y from −3.92 to 3.92, and y −3.52 above the notice band.

  To upgrade a video, write `ambientMotion: "breathe"` in each chapter that has `camera: "push-in"`. If the picture is wide, or reads from left to right, write `ambientMotion: "drift"`.

- 18069ca: aula has one HTTP API for the voices that are not its own. aula-cloud gets the list of these voices from `GET /voices` of the speech server of the install, and the sound of each sentence from `POST /speech`, with a JSON body. So an install can use the voices of each provider, with a small server that calls it. The contract is `docs/contracts/speech-server.md`.

  |                                                    | Before                                      | Now                                                      |
  | -------------------------------------------------- | ------------------------------------------- | -------------------------------------------------------- |
  | The 25 `phonon/<speaker>` voices                   | In the code of aula                         | In the list of their speech server                       |
  | `aula check` with a voice that is not of aula      | `voice-unknown`, or `voice-language`        | No finding: the build of the install checks the voice    |
  | The setting `speechServerUrl`                      | Necessary                                   | Optional: with no URL, the install has the voice of aula |
  | A build with a voice that the server does not have | It stops at the first sentence of the voice | It stops before the first sentence                       |
  | When all the speech of a voice is made again       | aula changes the cache number of the voice  | The speech server changes the `version` of the voice     |
  | When the speech server answers `429`               | The build stops                             | aula asks again, for 2 minutes at most                   |

- 6d6bbf4: The camera of a chapter has a focus. `s.play(s.camera.autoFocus(valve))` keeps the valve sharp, and the rest of the picture is blurred.

  - `s.camera.focus` has `set({ area, softEdge, blur })` and `animate.set({ … })`, as the light.
  - `m.Restore(s.camera.focus)` ends the focus. `s.fadeAll()` and the end of the chapter end it too.
  - The music is 6 dB lower while the camera has a focus, as with a light. The two together count one time.

- ce7136f: The camera of a chapter has a light. `s.play(s.camera.autoLight(valve))` keeps the valve as it is, and the rest of the picture gets darker (lighter on a light theme).

  - `s.camera.light` has `set({ area, softEdge, strength })` and `animate.set({ … })`.
  - `m.Restore(s.camera.light)` ends the light. `s.fadeAll()` and the end of the chapter end it too.
  - `m.Outline(...parts, { buff })` is the outline of one or more parts as one shape.
  - A thing on the screen (`s.addFixedInFrameMobjects`) is now always over the things in the world.
  - `RULES.md` says when to use the light, the active colour and the camera move. The new check `unlit-text` warns when the narrator says a text that is on the screen and not lit. A rule reads this as `lit` of a text.

- c825768: The zoomed camera of Manim (`ZoomedScene`) shows a small part of the picture a second time, larger, and the full picture stays. It is a part of the camera API.

  ```ts
  s.zoomedCamera.frame.moveTo(valve); // put the small frame on the valve
  s.activateZooming({ animate: true }); // show the small frame and the zoomed display
  s.play(s.zoomedCamera.frame.animate.moveTo(pump)); // the zoomed display now shows the pump
  s.play(m.FadeOut(s.zoomedDisplay, s.zoomedCamera.frame)); // remove the two
  ```

  - `s.zoomedCamera.frame` is the small frame: a rectangle around the part. `s.zoomedDisplay` is the zoomed display: a rectangle that shows this part larger. You move and colour them as other objects.
  - `s.zoomedCamera.autoZoom(parts)` puts the small frame on one object or a list, with the options of `s.camera.autoZoom`.
  - `s.camera.frame.set({ height })` sets the height of the camera frame, as `set({ width })` sets its width.
  - The two cannot be in screen space: `s.addFixedInFrameMobjects(s.zoomedDisplay)` is the error `zoomed-display-fixed`.
  - The check `picture-too-large` uses the size of a picture in the zoomed display too.
  - `m.FadeOut(a, b)` removes two objects that `s.addForegroundMobjects` keeps in front. Before, they came back after the fade.

### Patch Changes

- b9a6c26: `aula build` works for a project with many videos.

  **Before:** the build drew the texts of the slides of all the videos in one step, and the engine kept the memory of each drawing.

  **Now:** the build draws the texts of each video in a step of its own, at the same time as the chapters. The engine frees the memory of a scene when the scene ends.

- 340d1ca: A part with the light on it can change its size, turn, or go another way than the other lit parts, and the scene stays small.
- 5d48370: `aula.json` has all of a video, and `AulaVideo` goes away. The code files of a video are its chapters, its thumbnail and its
  theme.

  ```json
  {
    "id": "first-video",
    "title": "First video",
    "music": { "seed": "first-video" },
    "theme": "first-video/theme.ts",
    "thumbnail": "first-video/thumbnail.ts",
    "chapters": ["first-video/double-the-side.ts"]
  }
  ```

  - Each path starts at the folder of `aula.json`.
  - `title` is a text. The narrator speaks it. A word with another reading goes into the lexicon of the theme.
  - `music` is `false` or `{ "seed": "…" }`. `theme` is optional.
  - A file that is not there, a chapter that is two times in a video, and a wrong title are errors of `aula.json` with their
    line.
  - `resolveVideo` takes one argument, `VideoInputs`. `isAulaVideo`, the type `Lazy` and the error `chapter-static-import` go
    away.
  - `videos` of the facts of a project hook have `theme`, `thumbnail` and `chapters` in place of `module`.
  - A chapter cannot come from a function of a kit: `aula.json` names a file, and the default export of the file is the chapter.

- 9dc9dc9: New command `aula draw <file.png>`: it reads code from stdin and draws one object, an icon or a component, into one PNG file. The picture is a full frame with the theme of the project. The code can import the files of the videos and the kit, and an error has its line in the code.

  ```sh
  aula draw scale.png <<'EOF'
  import { m } from "@beff/aula";
  import bicycle from "./bikes/bicycle.svg";

  export default () => m.Image(bicycle, { height: 3 });
  EOF
  ```

- 6481790: `plot` and the other functions that draw many points on axes ask the engine for the ends of each axis one time, and not for each point. This includes `plotParametricCurve`, `plotPolarGraph`, `plotImplicitCurve`, `plotLineGraph`, `getArea`, `getRiemannRectangles`, `getGraphLabel` and `getVerticalLinesToGraph`. A curve that `m.alwaysRedraw` draws again builds faster.
- 7723538: The errors of a build are a list with fields. An error of the check in `build.json`, the record of `aula build-cloud`, has the same fields as a warning: the video, the chapter, the message, the fix and the rule. The two also have the file and its line.

  An error that a chapter throws has the number of the chapter in a field, and its message does not start with "video one, chapter 2:". The terminal shows its file and its line, as before.

  aula-cloud keeps this list with the build. In code mode, the pages of a build, a commit and a draft show each error alone, with a link to its file at that commit. An error of another step, for example `npm ci`, has the step and the end of its output. The log of a build has each error one time. For an agent, `list` gives the first 10 errors, and the new tool `errors` gives all of them with their fields, 50 at a time.

- 4167359: The error of a callback (an updater, a rate function, a path function) is thrown by the call that the chapter made, and always has a line. A chapter that catches it gets that error, and a later error is reported as itself. A function that returns a wrong value to the engine is an error with that value, and the code `js-callback-threw` does not exist.

  A full call stack gives the same output wherever the stack becomes full. When an error stops the check of a video, `aula check` prints the count line and the `next:` line, as for each other error, also for a project with one video.

- 32416d4: `aula check`, `timeline`, `preview`, `export` and `build` do the work on the chapters of the videos at the same time, on all the cores. Each chapter runs in one of several V8 isolates. An error that stops the engine in one video does not hide the findings of the other videos. `m.randomColor()` starts again for each chapter, so a chapter gets the same colours with and without the other chapters.
- 61de3f1: A step of `alwaysRedraw` or of an updater takes less time. To read a method of an object, JavaScript no longer goes through a `Proxy`. An updater that moves the ends of a line calls the engine two times, not seven. The pictures are the same.
- d05e797: `aula check` and `aula timeline` are native code of the `aula` program: JavaScript runs only the code of the videos. The commands print the same text and the same JSON.
- 8b1cf27: The model of `aula check` and `aula timeline` moves from the WebAssembly engine to the native code of the `aula` program. The commands print the same text and the same JSON.
- 0944d6b: The program reads the kind and the length of a clip from the file, one time in a run. Before, each run of a chapter gave all bytes of its clips to JavaScript and to the WebAssembly engine. `aula build` of a project with 325 MB of clips needs 0.7 GB of memory, and needed 2.1 GB.
- e012bb4: `m.Create` shows a picture file (`m.Image`). Before, the picture did not show during the animation, nor after it until something else changed on the screen.
- 997979a: `aula build` draws each chapter one time for its check, and does not draw it again to find formulas. A video with many moving objects and no formula builds faster. An error in a thumbnail now stops a plain `aula build`, with its file and line. `drewFormula` and `VideoPart` are not in `@beff/aula` now.
- 1f03bbb: The method says when to use the focus of the camera, and `aula check` finds a blurred text that the narrator says.

  - `RULES.md`, Storyboards 9: the light is for a part whose rest the viewer still needs. The focus is for a part whose rest the viewer does not need now, but later. A rest that the story does not need again leaves the picture.
  - `REVIEW.md`: the picture review asks if the focus blurs a thing that the viewer needs.
  - The warning `unlit-text` is for a text that is dark or blurred while the narrator says it.

- a41d901: The voice engine runs the network of the durations only when a call gives no durations. The live player gives them for each sentence, so it speaks a sentence in less time, with the same sound.
- 6303b82: `m.Image` works in the function of `AulaThumbnail`, as in a chapter. Before, it stopped with "called outside a chapter".
- 5c273a7: `aula` loads MathJax at the first formula. Before, it loaded MathJax for each chapter and each `aula draw`, also when they had no formula.
- a0b0cd7: `m.MoveAlongPath` runs in the engine, and the saved scene has its motion as a formula: the path, and the speed on it. Before, the scene had one position for each 1/60 second. The option `reverseRateFunction` of `m.MoveAlongPath` now works; before, it did nothing.
- 95bdb94: The WebAssembly engine has no music mixer any more. The program and the player make the music with their own Rust code, and the sound of a video does not change.
- 1331575: The highlighter of `m.Code` moves from the WebAssembly engine to the `aula` program, as native code. It uses Oniguruma, the regex engine of bat: an `aula draw` of one panel of TypeScript takes 0.65 s of processor time, and not 1.8 s. The program compiles the grammar of a language one time, and all the chapters of a command use it. Before, each isolate compiled it again. The colours are the same, and the engine file is 1 MB smaller.
- 3bfd0c2: - `plotImplicitCurve` and `m.ImplicitFunction` use one algorithm, and draw a curve as Manim does: lines that cross meet in one point, and a straight line has no waves. Before, there was a gap at each crossing.
  - A number that is `NaN` is an error that names the argument in `BarChart`, `roundCorners`, `plotImplicitCurve`, `ImplicitFunction`, `SpiralIn`, `StreamLines`, `choose`, `findIntersection`, the grid lines of a `Rectangle` and the colours of a vector field.
  - `findIntersection` refuses lists of different lengths. Before, it used a point at 0 for a missing item.
  - `aula check` reads an SVG file with an XML reader. A file that is not correct XML gets the error `asset-file` with the reason.
- 6e1bd7c: aula finds and reads all the files of a project in one place, for the code, the types, the pictures and the hashes. A file is its real path: two imports of one file, also through a link, give one module.

  - **Breaking change:** `import()` in the code of a video or a package is the error `import-dynamic`. Write an `import` statement. `import("./file.ts").Name` in a type is correct.
  - A symbolic link that leaves the folder of `aula.json` is the error `import-outside` on a computer too, as in aula-cloud.
  - `aula check <chapter>` finds the type errors of the themes, the chapter and what they import.

- 34d8033: `m.Transform` between an open shape (a line, an arc) and a closed one (a circle, a polygon) is smooth at every rate of the screen. The saved scene keeps the two shapes and the speed of the move, and not the shape on each frame.
- b13b3dc: aula-cloud: organizations own the projects. Each URL of a project starts with the address of its organization.

  **Before:** `https://videos.example.com/projects/finance`, `/v/<key>` and `/git/finance.git`. Everyone who signed in to the install saw each project.

  **Now:** `https://videos.example.com/acme/projects/finance`, `/acme/v/<link id>` and `/acme/git/finance.git`. A person sees only the private projects of the organizations of which they are a member. The URL of the MCP server is the same, `/mcp`, and each tool takes the address with the organization: `acme/finance`.

  - The page `/` shows **Your organizations**. An admin can rename an organization, and each old address continues to work.
  - Three new settings: `seedOrg` (an organization that the server makes, with its admin), `autoJoinOrg` (the organization that each person joins) and `canCreateOrgs` (whether people can make organizations). `seedOrg.adminEmail` takes the place of the environment variable `FORCED_ADMIN_EMAIL`.
  - An admin is an admin of one organization.
  - This release needs a start with no data.

- 7d2027a: A picture file (`m.Image`) that fades, moves, turns or changes its size is smooth at every rate of the screen. The saved scene keeps the start, the end and the speed of the move, as for a shape, and not the picture's place on each frame. A sheared picture now shows its shear.
- 172fd5e: A series of videos is now a playlist in each name of the API, a paragraph of narration has the name `paragraph` in the data, and Brazilian Portuguese has the one tag `pt-BR`.

  Change these names in your code:

  | Before                                                  | Now                             |
  | ------------------------------------------------------- | ------------------------------- |
  | The hook `series(videos, report)` of a rule of your own | `playlist(videos, report)`      |
  | `seriesFindings`                                        | `playlistFindings`              |
  | `languages: { "pt-br": { … } }` of a rule of your own   | `languages: { "pt-BR": { … } }` |
  | `"pt-br"` in each other `NarrationLanguage`             | `"pt-BR"`, as in `aula.json`    |

  The next build makes the speech of Portuguese videos again, one time, because the name of the stored speech has the language.

  In aula-cloud, `?chapterNumber=3&sentence=2` of the player is `?chapterNumber=3&paragraph=2`. Reset the install.

- eb3800b: A comment in the published types names no private package of aula.
- 2a0eb9c: The error of a move that makes the recording of a chapter larger than 1 GiB says how many shapes code changes in the move, and how many outlines the move keeps.
- 7f4e837: `@beff/aula` has no `chapterClips` any more: only aula itself used it. The engine has no functions that nothing calls, so it is a little smaller.
- 75b9a00: `m.Rotating` runs in the engine, and the saved scene has its motion as a formula: the center, the angle and the speed. Before, the scene had the whole shape one time for each 1/60 second. `m.Rotate` now obeys the options `remover` and `suspendMobjectUpdating`.
- dc8dcae: `aula check` of one chapter uses about 30 ms less processor time: the safe area of the frame is a constant. Before, each chapter computed it again. The safe area does not change.
- bf820d8: `renderChapter` has no option `prune`: a scene always leaves out the keys that the player can interpolate.
- a587cf7: The engine no longer has a copy of the voice model (`tts-model`), which only the tests of aula used. The `aula` program runs the model in native code, and a page runs it in a WebAssembly file of its own.
- 27e8f69: A Mobject keeps its list of children and its family until they change. `group.submobjects[i]`, `group[i]`, `group.length`, `for (const x of group)` and `group.getFamily()` in a loop or an updater cost about the same as an array of the video.
- 4f247ed: The lines of a table (`lineConfig` of `m.Table`) take the same options in the engine as each other shape. The error for a bad value names the method of the option, as for a shape: `Mobject.setStroke: color …`, in place of `Table: strokeColor …`.
- 54f21b3: aula-cloud: a build and a download have a number that stays, and each try to make one is a run with its own number and its own log.

  **Before:** A second try of a commit was another build. An agent could not stop the work or read its log. A publish wrote a copy of the build of the draft.

  **Now:** A commit has one build, and equal requests for an MP4 file have one download. **Retry** starts a new run of the same build or download. A publish makes no build: the version has the build of the head of its draft.

  | Tool                 | What it does                                                                                  |
  | -------------------- | --------------------------------------------------------------------------------------------- |
  | `export`             | Asks for an MP4 file. It answers with the two numbers: download 123, run 456.                 |
  | `run` (new)          | Gives the state of a run and the end of its log.                                              |
  | `stop` (new)         | Ends a run and its programs. The next run of the queue starts.                                |
  | `retry`              | Takes the number of a run, and starts a new run of its build or download. It answers at once. |
  | `download` (new)     | Gives the link of the file of a download.                                                     |
  | `errors`, `warnings` | Take the number of a run.                                                                     |

  - The database tables changed: start the server with no data.

- fe5a369: An error that stops the engine of aula has its text, the video, the chapter and the line. Before, the command stopped with `wasm trap: cannot enter component instance`. When a chapter needs more memory than the engine can have, the error `limit-memory` says so and says what to do. A chapter can now make more than 16 million objects.
- fbed2c8: `aula.json` lists the videos of a project, in its playlists, and the entry file goes away.

  ```json
  {
    "language": "en",
    "theme": "./theme.ts",
    "title": "Aula videos",
    "playlists": [
      {
        "id": "basics",
        "title": "Basics",
        "theme": "./basics-theme.ts",
        "videos": [
          {
            "id": "first-video",
            "title": "First video",
            "music": { "seed": "first-video" },
            "thumbnail": "first-video/thumbnail.ts",
            "chapters": ["first-video/double-the-side.ts"]
          }
        ]
      }
    ]
  }
  ```

  - `AulaSeries` and `AulaLibrary` go away. The theme of a playlist is a file.
  - A new video in the list changes no other video. `aula check --video <id>` loads only that video.
  - The first page of a site is always the page of the project, with a part for each playlist.
  - `aula timeline`, `aula preview`, `aula export` and `aula check <chapter>` always need `--video <id>`.
  - The rules `project-layout` and `project-import` also check a project of one video.

- caf3c33: The `aula` program reads the text of a video in native code: it makes the narration script from the written title, headings and `say` items. The engine has no G2P, so `@beff/aula` no longer exports `checkTitle` and `titlePlace`, and `checkLexicon` gives only the entries with a wrong shape. When the download of the G2P fails, `aula check` gives the error with the findings of the video, on stdout.
- e0ecacf: The voice engine makes the harmonics of a voice 8 at a time, and the softmax of its attention in one loop with SIMD. A sentence takes about 14 % less time, with the same sound.
- 1cb217a: The `aula` program checks the voices of a video itself, so `@beff/aula` no longer exports `checkNarrator`: `aula check` gives the same errors. The error `voice-unknown` has one text. The playlist hook of a rule gets no music for a video that did not load.

## 0.53.1

## 0.53.0

### Minor Changes

- 76eedfd: The voices whose speech is made before a person watches are now called the prebuilt voices of a video. The names in the code follow:

  - The theme field `theme.narration.preNarrators` is now `theme.narration.prebuiltVoices`.
  - The error `narrator-not-pre-narrated` is now `narrator-not-prebuilt`, and `voice-not-prepared` is now `voice-not-on-cloud`.
  - In the catalogue, the field `prepare` of a voice is now `cloud`, and its type `Prepare` is now `CloudSpeech`.
  - In the metadata of `aula build` and in the host data, `preNarrators` is now `prebuiltVoices`. In the host data, `narration` is now `prebuilt`.

- 97a44ef: The scene of a chapter has the hash of each picture that it shows, not the picture file. `renderScene`, `renderChapter` and `renderThumbnail` give `scene` as an object: `bytes` is the scene, and `pictures` has each picture file with its name, the SHA-256 of its bytes. The types are `SceneFile` and `ScenePicture`.

  The rate of the chapter card is a built-in rate, so a scene has no table for it: each scene is up to 32 KB smaller.

- e2fca42: `aula check` records the scene of each chapter and measures it after gzip. A scene of more than 1 MB is the error `limit-scene`.

  The new rule `heavy-object` of the method warns before that, when the objects that one line shows take more than 250 KB of the scene. Both say what takes the most bytes, and how to fix it.

  A rule can read the size: `TimedChapter` has `scene`.

- 20f0379: The site list of `aula build` (`site-<hash>.json`) is one Rust type. Its JSON, its TypeScript type and the parser of the player come from that type, so a new field of a voice cannot be missing from the list.

  - The list has no `paths`: each video in it has its `bundle` and its `manifest`, and the hosted files are in `hosted`.
  - The catalog of the engine is `engine.catalog`, not `engine.site.catalog()`. The arrays of `NarrationCatalog`, `Voice`, `LanguageInfo`, `LanguageFiles`, `MusicTrack` and `MusicInstrument` are read-only.

### Patch Changes

- f27ee9a: The manifest of a video bundle (`aula-bundle-<hash>.json`) has no `format`: the player reads only a bundle of its own version of aula, which `aula` gives. The player keeps the picked voice as `{ "narrator": "phonon/hugh" }` in `aula.narrator`. A file of the update notice that does not parse makes the CLI ask npm again.
- 5219a55: `@beff/aula` exports the type `VideoPart`, the second argument of `drewFormula`.
- fb7fdb4: `aula build --prebuilt` and the new command `aula mix <speech> <out>` mix the final sound of each chapter, the voice and the music, for each prebuilt voice. The site has these sounds in `aula-mix/`, and no speech of a single sentence and no stem of the music.

  A page with prebuilt voices plays only these sounds. The speed changes the voice and the music together, with the same pitch. The page has no settings of the pauses and of the music.

- ebd46b7: The player loads MathJax (1.7 MB) only for a video or a thumbnail that draws a formula. `aula build` draws each chapter and thumbnail to find the formulas, and writes the result in the manifest of the video (`formulas` of `aula-bundle-<hash>.json`).
- 2b6ccd7: `NarrationLanguage` of `@beff/aula` is the type that `LanguageInfo` and `LanguageFiles` use. Before, they used a second type with the same name and values, which no import could name.
- 45385cc: The bundle of a video has its narration script (`<video>/script-<hash>.json`), and the player reads it. It does not make the script again from the chapters, so it downloads the G2P (about 6 MB) only when a voice first speaks in the browser. A prebuilt page never downloads it.

  A prebuilt site has a file with the times of each video by each prebuilt voice, in `aula-speech/`. The player has the real length of the video before any audio loads.

- 71a1b42: The engine shapes the words of the captions one time, and the player draws a caption from that data in the sampler (8 KB more after gzip), with no font. The worker that draws the frames no longer loads the engine for a caption. The captions look the same.

## 0.52.1

## 0.52.0

### Minor Changes

- 4a3e490: aula checks the types of the videos. Each command that loads the videos starts the check at the entry of `aula.json` and follows the imports. A type error stops the command, with its file, its line and the code `TS<number>`. There is nothing to install or to set. `aula install` no longer installs `typescript` and `@types/node`.
- 8c2bb84: The rule `file-names` checks only the names of code files: `.ts`, `.tsx`, `.mts`, `.cts`, `.js`, `.jsx`, `.mjs` and `.cjs`. It does not check other files, for example a `Dockerfile`, and it does not check folders. A kit can give a style to other files with a pattern, for example `"**/*.svg": "snake_case"`. The field `files` of `RepositoryFacts` has only files: `RepositoryFile` has no `kind`, and the type `FileKind` is deleted.
- 6630669: `theme` in `aula.json` takes only the relative path of a module, and the default export of that module is the theme. A kit is a folder of modules that a video imports with a relative path, for example `import { kit } from "../shared/my-kit/index.ts"`.

  An entry module or a theme module with no default export gives one error at that module, with its fix.

  aula-cloud installs only the packages of npm, so a kit that was a local package worked on a computer and failed after a push. A kit that is a module needs no install.

  The tradeoffs:

  - `theme` does not take the name of a package. To use a theme of a package, export it from a module: `export { theme as default } from "a-package";`.
  - aula finds a package only in `node_modules`. It does not read `pnpm-workspace.yaml` or `workspaces` of `package.json`.
  - aula does not check the types of a linked package: it is a package as any other. It checks the types of each module of the repository.
  - `theme` of `RepositoryFacts` always has a value.

- 41ce4f3: Brazilian Portuguese narration reads its text with aula-voice's own neural G2P, in place of eSpeak NG. The first Portuguese run downloads its model file (about 6 MB). The phonemes of a Portuguese reading (`pronounce`, the video lexicon) use the symbols that `aula tokens --language pt-BR` shows now, and a reading with another symbol is an error. `aula check` gives a Portuguese video the note `unknown` for a word that the G2P does not know, and the note `unsure` for a word whose phonemes the G2P is not sure of, in place of the one note `missing-data`.
- 0d1a468: Spanish narration reads its text with aula-voice's own neural G2P, and eSpeak NG is not in aula now. The first Spanish run downloads its model file (about 6 MB). The phonemes of a Spanish reading (`pronounce`, the video lexicon) use the symbols that `aula tokens --language es` shows now, and a reading with another symbol is an error. `aula check` gives a Spanish video the note `unknown` for a word that the G2P does not know, and the note `unsure` for a word whose phonemes the G2P is not sure of. The note `missing-data` does not exist now. The license of `@beff/aula-cli` is MIT, because the GPL code of eSpeak NG is gone.
- 07181a0: aula has no draft videos: `check`, `build` and the other commands use each video in `videos`. The field `draft` of `AulaVideo` and the option `--include-drafts` are removed, and each gives an error. To keep a video out of a site, remove its line from `videos` and its import. Keep work that is not complete on a branch.
- 282e645: A video can no longer change the mode or the accent colour of the player: `mode` and `page.accent` are not in the theme, and the error `accent-contrast` is gone. The types `Mode`, `ColorPair` and `ColorPart` are gone too.

  - The page is light or dark as the computer is, or as the person who watches chose.
  - The tabs, the selected chapter and the focus ring have the accent of aula, for each video.

  A video still chooses all the colours of its own picture, with `theme.picture`.

- 7d3acb9: An import with a path that goes out of the folder of `aula.json` is an error, `import-outside`, in each command. An absolute path is the same error. The error is at the line of the import. No setting turns it off. `entry` and `theme` of `aula.json` must also be in the folder (`bad-entry`).

  Before, `aula build` made a site with no chapters for a video from a folder above, and showed no error.

  To use a file from another folder, move it into the folder of `aula.json`. Two repositories that need the same file each have their own copy.

  `videos` of `RepositoryFacts` has no video of a package, so `repository-layout` gives no warning for it.

- d067982: The player is the same for each video. The group `page` is not in the theme.

  - The bars around the picture are always dark. `theme.picture.background` colours only the picture.
  - Each video has an article and slides. `aula check` looks for an empty last picture (`slide-empty`) in each video.
  - The player shows no message when the picked voice is not the first voice of the video. The picked voice speaks when the video has it.

- 53c8fa1: The stored speech is now one sentence with no pause in it, and its name is a hash of the voice, the cache number of the voice, the language and the text of the sentence. The engine adds the pauses when it puts the sentences of a cue together. So a change of a pause, of one other sentence, of the order of the chapters or of the version of aula makes no speech again: not in aula-cloud (`aula-speech/<hash>`), not in the player, and not in `aula export`, which now keeps its speech in the `aula-speech/` folder of the asset cache.

  The metadata of `aula build` has the sentences of each cue, the narration language and the cache number of each pre-narrator, and the host data has `speechFolder`. `@beff/aula` no longer exports the type `VoicePins`.

### Patch Changes

- d4fd5e8: A chapter with no `metaphor` or no `timeline`, or with a value of the wrong type, gives an error at its `AulaChapter` call. The error names the field and has a fix.
- 452adae: `m.theme.narration.narrator` reads the default voice from the open aula run. Outside a run, it gives the error "the authoring API (m.\*) ran outside an aula run", as `m.Circle()` does, in place of an empty voice id or the voice of a closed run. As a result, `m.mergeTheme(m.theme, part)` also needs an open run. A theme part without `m.theme` does not. The `aula` commands and the player load a video in an open run.
- a4d661d: The G2P, which turns the text of the narration into phonemes, reserves its memory one time, when its model loads. Before, it reserved memory again for each longer sentence. A text of more than about 250 words with no sentence end is now an error: before, the limit was about 1,000 words.
- 58a313e: A sentence with more than 250 phonemes is the error `sentence-too-long` of `aula check`, at the line of its `say`. Before, aula cut the sentence into two parts with no message, and the intonation could change in the middle. Write the sentence as two sentences. `aula tokens` also does not cut a text: it gives the whole text in one batch.
- e59a117: The comments of the types of `@beff/aula` have no issue numbers and no names of private packages.

  aula-cloud: `/register` and `/token` read a request that is too large to its end, up to 8 MB, and then refuse it. The client always gets the answer 413, not a closed connection.

  The title of the warnings of a build, on its page in aula-cloud, is a heading for a screen reader.

- 1656f33: The music of every video is 2 dB quieter: it is 28 LU under the voice while the narrator speaks (it was 26), and about 18 LU under it in a long pause. The voice does not change. A level that a person set in **Music** of the player settings stays the same.
- 6c66a7f: The narration reads these texts correctly, with each voice:

  - A word before "!" or "…" keeps its lexicon entry, its number and its unit: "3.5 GB!" is "three point five gigabytes!". "n!" is "n factorial".
  - A number ends its sentence, also before a small letter: "… at 9.5%. npm holds …" is two sentences, with a pause.

  The errors `lexicon-symbols` and `pronounce-symbols` now find a part of an English symbol, for example an `a` that is not in `aɪ` or `aʊ`. Write the phonemes as `aula tokens` shows them. A key of the lexicon cannot end with "!" or "…": write the key with no mark.

  `aula tokens --video <id> <chapter>` gives the phonemes of each `say` of a chapter, with each `pronounce` and the video lexicon.

- dc73c64: The engine converts all times between seconds, samples and frames with one clock and one rounding rule, also for the music, the camera, the speed of the player and the sync check of `aula export`. The type `NarrationCatalog` has `frameSeconds`, the seconds of one frame.
- 0eab47a: The player checks the whole manifest of a video bundle. When a field is missing or wrong, the player refuses the bundle, and the error names the video.

  `aula check --snapshot` writes a time that is a whole number as `4.0` and not as `4`. The value is the same.

  `TRACKS` of `@beff/aula` has the tracks in the order of the music library: `"major-125"`, `"minor-94"`, `"major-107"`.

- da3d45e: A font file that is too large has the same error text as a picture: `fonts: "fonts/big.ttf" is 10.5 MB, and the limit is 10.0 MB`. aula gives the error of a picture or a clip that is too large before it reads the file.

  aula-cloud: a build with a sentence pause from `0.000001` to less than `0.00001` seconds no longer fails with `wrong cue hash`.

## 0.51.0

### Minor Changes

- d3298e2: A voice has one id, no matter who speaks it: `aula/george` and `phonon/zoey` are the same names in a browser, in `aula export` and on aula-cloud. A video with no `theme.narration` builds on aula-cloud, with the voice of aula. The Narrator dialog of a video on aula-cloud shows each voice one time.

  `aula check` gives `voice-not-prepared` when `aula.json` sets `cloud` and a pre-narrator is not a voice that aula-cloud prepares. In the catalogue, a voice has `family` and `prepare`, and the types are `Family` and `FamilyPhonemes`.

## 0.50.0

### Minor Changes

- 9e1b83a: English narration reads its text with aula-voice's own neural G2P, in place of misaki. The first English run downloads its model file (about 5.8 MB). The phonemes of a reading (`pronounce`, the video lexicon) use the symbols that `aula tokens` shows now: `eɪ`, `aɪ`, `əʊ`, `aʊ`, `ɔɪ`, `æ` and `ə` in place of `A`, `I`, `Q`, `W`, `Y`, `a` and `ᵊ`. A reading with another symbol is an error. Greek letters and more symbols of mathematics are said as words by every English voice. `aula check` gives the note `unknown` for a word that the G2P does not know, and the new note `unsure` for a word whose phonemes the G2P is not sure of. Each note has the phonemes of the word. The error `limit-narration-text` is gone. The type `NarrationCatalog` has `textModels`, the files of the G2P.

## 0.49.1

### Patch Changes

- ecdaa15: The pages of a site load a smaller engine. `@beff/aula` does not export the type `PageMusic`: no function used it.

## 0.49.0

### Minor Changes

- 6371be0: The captions break their lines with a list of small words for each language, in English, Portuguese and Spanish. A Portuguese or Spanish video no longer downloads a tagger of 6.4 MB, and `aula build --copy-cdn` no longer copies one. Some lines break at another word than before.

  The type `NarrationCatalog` has no `taggers`, and the type `LanguageFiles` is removed.

- f4895d0: `@beff/aula` has no entry for Node. Removed: `@beff/aula/node`, with `nodeEngine`, `aulaFiles` and the type `AulaFilesPlugin`, and the type `TexSource` of `@beff/aula`. Delete the tests that use them: check a video or a kit with `tsc`, `aula check` and the stills of `aula preview`.
- d24eb29: The theme has rules for the files of the repository. `aula check` runs them one time for the repository.

  - `file-names` is new in the theme of the method. It warns when the name of a file or a folder is not in `kebab-case`. The option `names` gives the style of each glob pattern: `kebab-case`, `camelCase`, `PascalCase`, `snake_case` or `any`.
  - `repository-layout` and `repository-import` are now rules of the method. The theme can turn them off or make them errors. A theme without the rules of the method does not get their warnings.
  - A kit can write its own rule with the new hook `repository`. The hook gets the files, the modules, the videos and the imports of the repository (`RepositoryFacts`). `@beff/aula` exports the type of each part: `RepositoryFile`, `FileKind`, `RepositoryModule`, `RepositoryVideo` and `RepositoryImport`. `matchesGlob(pattern, path)` of `@beff/aula` compares a path with a glob pattern.

  ```ts
  export default m.mergeTheme(method, {
    rules: {
      "file-names": [
        "error",
        { names: { "**/": "kebab-case", "**": "snake_case" } },
      ],
      "repository-import": "off",
    },
  });
  ```

- f4895d0: `@beff/aula` and `@beff/aula-method` have only types, no JavaScript and no WebAssembly. The code of both is in the `aula` program of the same version, which runs the chapters and the kits. `tsc` and the editor work as before.

  - `@beff/aula` is about 0.6 MB, and was 37 MB. Its license is now MIT: the parts with other licenses are in the program.
  - `@beff/aula-method` keeps its skills, `METHOD.md`, `RULES.md`, `REVIEW.md` and `reference/`.

  An import of one of them in Node fails: run the code with the `aula` program.

### Patch Changes

- 2d797f5: The error text and the reference about `preNarrators` name `cloud-phonon/zoey`, a cloud voice that aula-cloud offers.

## 0.48.0

## 0.47.0

### Minor Changes

- e707b79: The English aula voice is now `aula/george`, a British male voice (aula-voice v0.0.1-george, taught by Ming-3.0-tts, MIT). It is the default voice of `en`. `aula/emma` is removed: change `aula/emma` to `aula/george` in your themes. The weight files of the three aula voices are new (20.3 MB each): aula downloads them again one time.
- 28b8298: The music is easier to hear, and it is at the same distance under each voice. aula measures the loudness of the narration, and puts the music 26 LU under it while the narrator speaks, and about 16 LU under it in a long pause. In the player's Music panel, "Level (dB)" is now "Under the voice (LU)". The player ignores a music mix that it kept before this version: set it again.

### Patch Changes

- fa1e58a: A chapter is a whole number of frames long: it can have up to 1/30 second more silence at its end. A change of one chapter no longer moves the frames of the chapters after it.
- 4903b7f: `aula dev` starts a local server that plays the videos of the repository in the browser. When a file changes, the page shows the change. `aula build <out>` writes the site: the videos as plain files for any static host.

  The commands `aula web` and `aula site` are gone: use `aula dev` and `aula build`, with the same options.

- 25c46fc: `@beff/aula` depends on `@beff/diy` 0.0.39.

## 0.46.0

### Patch Changes

- 1f1e3b1: aula-cloud builds only a repository whose `aula.json` sets `cloud`: the step `site` refuses another with `aula.json has no cloud: set "cloud": "<APP_URL>"`. A cloud build pre-narrates only cloud voices. A local voice (`aula/…`, `phonon/…`) narrates live in the full player, so its cues are work and storage for nothing. When `aula.json` sets `cloud`, `aula check` and `aula site` refuse a local voice in `preNarrators` with `cloud-local-pre-narrator`. The narration step of aula-cloud and the MCP tool `narrators` refuse it too, before any narration. The web app offers only cloud voices as narrators. The examples and the error hints name only cloud voices.

## 0.45.0

### Minor Changes

- 3c2425f: Set the initial narrator with `theme.narration.narrator`. List the voices a host prepares in `theme.narration.preNarrators`. The list defaults to the initial narrator alone. `aula check` reports `narrator-not-pre-narrated` if the list omits the initial narrator.
- 518e8b4: Build sites without audio. Use aula narrate to make missing cues and choose the initial narrator and pre-narrators for each hosted video. The full player also offers live voices.

### Patch Changes

- b3caca7: Check for unused and unreachable code in the TypeScript packages. Video and kit code keep the same checks.

## 0.44.0

### Patch Changes

- 7ac9095: Each aula voice now has a speaker name, and each language has a default voice. The aula voice ids are now `aula/emma` (en), `aula/dora-pt` (pt-BR) and `aula/dora-es` (es); the old shared aula voice id is gone. A video without a recommended narrator, and a viewer without a kept narrator setting, get the default voice of the language. A video that recommends the retired shared aula voice id is `voice-unknown`; a player ignores a kept setting for it and uses the recommended voice. A voice id never changes its weights: a new model is a new voice, and a retired id is ignored in the player.

## 0.43.2

## 0.43.1

## 0.43.0

### Patch Changes

- 00ecad5: aula-cloud now limits what a person and an agent can start. Each install sets its limits in the required field `limits` of `aula-cloud.jsonc`: `buildsPerPersonPerHour`, `buildsAtOnce`, `tokensPerPersonPerHour` and `toolCallsPerPersonPerHour`, each a whole number of 1 or more. `npx aula-cloud wrangler` refuses a config without `limits`, or with a missing or wrong field, and names the field. To upgrade an install, add `limits` to `aula-cloud.jsonc`, run `npx aula-cloud wrangler`, then `npx wrangler deploy`.

  A build over `buildsPerPersonPerHour` is refused: its commit has the state `refused` in `list`, on its draft and commit pages and on its build page, with the message that gives the time to push a new commit. The build starts no Container and is not built later by itself. A build waits for a free slot when `buildsAtOnce` builds run. A write token of `remote` over `tokensPerPersonPerHour` or an MCP tool call over `toolCallsPerPersonPerHour` gets HTTP 429 with the time to try again.

  The authoring API does not return an object of an ended run in place of a node of a later run that reuses its id.

- ee6636c: The authoring API keeps the wrappers of objects, the run and the chapters of a chapter pass with its engine client. A process can make a second engine client one after the other: the objects of its chapter are its own, not an object of the first client that has the same node id.

## 0.42.0

### Minor Changes

- 0ef982f: The player no longer draws a top bar or reads the `<meta name="aula-host">` element. A host that shows a bar draws it in its own page, as `@beff/aula-cloud` does above the frame of the video. Every video gets the host's bar, including videos made with an older aula.

### Patch Changes

- 8e1c6bc: The player shows a caption at the same size on the screen, whatever the size of the player: Small about 18.8, Medium 22.6 and Large 30.1 CSS pixels (the size of a 1080 px tall player before). On a small player the words break into more lines. An MP4 export keeps its caption size.

## 0.41.0

## 0.40.0

## 0.39.0

### Minor Changes

- ab40102: `aula check` warns `repository-layout` and `repository-import` when a repository is not in the suggested layout. A video module is `<id>/index.ts`, its chapters are directly in its folder, other code is in a video folder or `shared/`, videos import only their own folder, `shared/` and packages, and `shared/` and the theme import only `shared/` and packages. A repository of one video with no folders gets no warning. The warnings do not change the exit code unless `aula.json` has `"warningsAreErrors": true`. The reference and the `aula-video` skill describe the layout.

## 0.38.0

## 0.37.1

### Patch Changes

- dffa0f7: A video with music and no track gets `"major-107"`: `m.theme` gives it, and that default never changes. The error `track-missing` is gone. A track that a theme names still wins.

## 0.37.0

## 0.36.3

## 0.36.2

## 0.36.1

## 0.36.0

### Minor Changes

- 28b6e6d: Breaking: the folder with an `aula.json` is a repository. `VideoInputs.rootTheme` is now `repositoryTheme`, and each `aula` command takes `--repository <folder>` in place of `--root <folder>`. The documentation of the method, the help text of the CLI and the text of aula-cloud use the word "repository".

## 0.35.0

### Minor Changes

- eae8d30: `@beff/aula` owns the module global of the open run and no longer exports it. Other packages get the engine from the capability bag: async code calls `await getEngineMemoized(capabilities)`, and sync code calls `getEngine(capabilities)`. `getEngine(capabilities)` fails before the entry awaits the load, with a hint to await `getEngineMemoized`. The public engine accessor export of `@beff/aula` is removed. The text functions of `aula-engine` take the capability bag first, and `nodeEngine()` gives a bag with the engine loaded.
- 4728196: A rule gives a `summary`: one sentence on what it finds. `reference/kits.md` of `@beff/aula-method` has one generated table of the rules of the method, their default severity, their options and their values for each language, and `pnpm check:static` checks that it is current. The method docs give a rule id and link to that table; no other file copies a rule default or lists the rules. A rule that a project writes gives `summary` too.
- 755543f: The style rules of `aula check` are one theme field, `rules`: a record from the rule id to a rule or its setting (`"off"`, `"warn"`, `"error"` or `[severity, options]`). The old list field is removed. `m.mergeTheme` applies the parts in order for each id: a later rule replaces the rule and its settings, and a later setting changes the severity and lays its options over the options before them and the defaults of the rule. A video, a series or a kit can turn a rule off or change a limit with its theme part: `theme: { rules: { "slow-move": "off" } }`. `Rule` has no `id` field (the key in `rules` is its id), and `Rule.severity` is `"off"`, `"warn"` or `"error"`. A part with an unknown rule id (with the nearest id), a wrong severity, an unknown option or an option of the wrong type is an error.
  `@beff/aula-method` exports the value `method`, a `ThemePart` with only the rules of the method. The old `method` function, its config types and the `rules` export are removed; each rule stays exported by name. The 26 style values that the old function copied from `m.theme` are removed: `m.theme` holds the look, its default narrator and pauses, and the theme narrator field only recommends a voice. `ThemePart["rules"]` types the ids and options of the rules that a package adds to `RuleOptions` by declaration merging, so a wrong id or option is a type error.
- dd60f33: `aula check` notes for a word that has a reading for one reader but none for the other now name the missing reading: `phonemes` when a word has no phonemes (a voice that reads phonemes says its `say`) or `text` when a word has no `say` (a voice that reads text says it as written). The note kind is `reader`. The engine names the readers of a word `phonemes` and `text`: `@beff/aula` exports the `Readers` type in place of `Providers`. The narration catalog gives the sentence limit as `sentenceWords` in place of `chunkWords`.
- 1c98057: Remove the `text-brief` rule. It measured each value of a number that counts as a new text, so a counter could never pass. `layout-brief` still finds a text that leaves in the move that shows it, and now quotes the last value of a number that counts. The timed moves of a chapter have no `texts` any more, and `TimedText` is gone.
- 2466f21: A rule can give options for each narration language with `Rule.languages`: the language of the repository's `aula.json` selects them. The `fast-chapter` rule of the method uses 165 words a minute and `long-paragraph` uses 40 words for pt-BR and es, so a pt-BR or es repository needs no copy of these limits in its `theme.ts`. An option given in the rules of the theme wins in every language.
- 26f6770: The notice of a voice is decided in one place: the catalog of the engine. `voice.notice` gives the notice of a voice when its licence needs one, and `run-notice(voice, video)` gives the notice of the voice, the notice of the video, or both (with the voice notice first). `renderChapter` takes the required `voice` option and draws its notice in the fixed notice band; `aula check` draws only the notice of the video.

  `resolveVideos` no longer takes a voice or a notice: `theme.narration.narrator` is only a recommendation and `theme.picture.notice` is only what the author wrote. The build resolves the voice with `effectiveVoice`, the export uses `run-voice`, and the player draws the chapters again for a new voice without resolving the entry again. `withVoiceNotice`, `VOICE_NOTICE`, `nonCommercial`, `recommendedVoice`, `LazyVideo.recommended` and `--notice` are removed. `picture.notice: false` removes only the notice of the video; the notice of a non-commercial voice still shows. The MP4 tags and log line use `run-notice` and `voice.notice`.

### Patch Changes

- 4ff4431: The engine owns the tagger files and the music library: the catalog gives the tagger files, the stems of each track, the default voice and the mix, and the music calls take a track id and a seed. TypeScript keeps no copies of these files or values. The output is the same.
- c31d8e6: `aula check` checks the recommended narrator of each video against the catalog and the language of the repository: a recommendation is `voice-unknown` or `voice-language` at the `AulaVideo` call when it is not a voice or does not speak the language. `aula check` reports both with no voice loaded, and a voice given with `--voice` is still checked at load. The cue task that times the sound of a cue is named `soundTime`; only the narrators use it, and `aula check` times with the predicted clock.
- cff16d2: `aula check` takes the lines, the counts, the progress lines and the exit sense of a check from the engine's `check-run` resource. `aula export` checks its video with the same resource. The output of `aula check`, with and without `--json`, and of `aula export` is the same. `aula site` and `aula web` list the videos with the engine's `run-videos`.
- 259366a: `@beff/aula` exports the music and tagger types of the narration catalog (`BedDucks`, `BedMix`, `LanguageFiles`, `MusicInstrument`, `MusicTrack` and `PageMusic`). The engine build writes its generated constants and sampler exports before any module imports them, so a clean build completes.
- 4eed66f: Every video reserves the notice band at the bottom of the frame, with or without a notice (ADR 22). The layout of a video no longer depends on its notice or its voice: `toEdge(m.DOWN)` and `toCorner` always stop above the band, and `notice-overlap` checks every video. A video with no notice draws nothing in the band, which stays the background of the theme. `noticeBand` is gone from `@beff/aula`, `stage.noticeBand` is always a rect, and the engine's generated `NOTICE_BAND` constant gives the band's share. The WIT drops `set-notice-band` and the `notice-band` field of the export options, and the renderer takes no notice band.

## 0.34.0

### Minor Changes

- a7575d4: `index.ts` is no longer special (#1588): a repository is a folder whose `aula.json` names its entry module. A folder with no `aula.json` stops each command with `error[no-aula-json]`, and its hint gives the file to create. The error `not-index` is gone: a wrong default export is `not-entry`. The bundle of `aula web` and `aula site` resolves `./foo` only to `./foo` or `./foo.ts`, as Node does, not to `./foo/index.ts`.
- 678b202: `m.MathTex` and `m.Tex` work in a kit's tests (#1592), and `@beff/aula` exports no load function. `loadEngine` is gone. A kit's Vitest lists the setup module `@beff/aula/vitest`, which loads the engine: replace your setup file with `setupFiles: ["@beff/aula/vitest"]`. The package bundles the part of MathJax that it uses, in a file of its own, and ships the MathJax license (Apache-2.0) in `dist/licenses/`.
- ce2c3b7: A command names a chapter by its number, as the chapter list of the page shows it: `aula check 2`, `aula preview <out> 2:40`, `aula timeline 0` (0 is the title card). The command loads only the modules of the chapters that it names, so a half-written chapter does not stop the check of another one. A chapter module that throws when it loads, or that has no `AulaChapter` as its default export, is now an error of that chapter only, with its number (`video <id>, chapter 2: …`). Every message names a chapter by that number (0 is the title card), so it can be copied into a command: `aula check` reports it and checks the other chapters and the other videos, and `aula web` shows the other videos. `resolveChapters` takes the numbers of the chapters to load.
- 4c6492e: `aula export` draws the captions in the picture by default, the same way the player draws them. The engine lays out each caption block once: the blocks end at the end of a sentence ("e.g." does not end one, "…" does), and the lines are measured in the house font. The player, the transcript, the export, the SRT file and the subtitle track all get the same blocks and lines. In the player, the size setting scales the caption and no longer breaks its lines again. `--captions` picks the output: `picture` (the default), `track` (a clean picture and a soft subtitle track), `srt` (a clean picture and an SRT file next to the MP4, with its name) or `off` (no captions). The `--srt` option is gone: use `--captions srt`.

  The engine has one clock and one timeline of the video: the pace of each cue, its waits, the start of each chapter, its clips and its captions. The player, the export, the transcript and the SRT file read the same times, so the picture, the sound and the captions agree at every frame, and a pause of the same length gives the same samples between two cues and between two sentences. `ChapterRun` has the chapter's `timeline` (`DrawnTimeline`) in place of `frames`, `chapterSeconds`, `waits`, `embeds`, `moves` and `narration`; the types `NarrationWait` and `PlayedEmbed` are gone.

- a4cd9a0: The G2P data and the taggers are capabilities: `getG2p` gives the engine with the G2P data, and `getTagger(language)` the engine with the tagger of the language. `nodeEngine()` of `@beff/aula/node` gives both, so `await using run = await videoRun(await nodeEngine())` does not change. A bag of your own that reads text takes them from `nodeEngine()`. A file loads at its first use, as before.
- 39d1ff3: Chapters are lazy parts, as the thumbnail is: write `chapters: [() => import("./first-chapter.ts")]`. The entry of a site then holds only the titles, the themes and the thunks. The page imports it and calls `video.thumbnail()` to draw a card, and loads the chapter files of a video only when it plays that video. `aula check` of whole videos, `aula site` and `aula web` fail with `chapter-static-import` when an `import` statement brings a chapter module into the entry or into a thumbnail module.

  The page lists the videos from the site bundle that `aula site` and `aula web` write, and loads no chapter to list them. `aula site` and `aula web` draw no thumbnail: `aula check` draws each one and finds a thumbnail that throws.

- 9cad4f1: New `AulaLibrary({ id, title, description, series })`: the root of a site that holds series. Its root is a landing page with one row of cards for each series, and each series has a page at `<site>/<series>/`. A series holds only videos, and gets a `description`. The player shows the series of its video and has a link "All videos" back to the root. Nested series and their sections are removed. `AulaVideo` has a required `thumbnail: (theme) => m.Mobject`: the picture of the video in the lists, drawn in the page (`thumbnail-missing`, `thumbnail-invalid`); `aula preview <out> thumbnail` writes it. The pages have no `og:image`.
- e38599c: MathJax loads at the first `m.MathTex` or `m.Tex` in Node, not before (#1616). A kit's test file with no formula no longer loads it: its setup module `@beff/aula/vitest` takes about 70 ms less for each file. The `aula` command also loads MathJax only for a video with a formula. The constructors stay sync.
- d95b99e: The minimum text size is 28 (#1544). `layout-tiny` warns at a text below font size 28 (it was 14): at 28 a text stays readable on a phone in portrait. Storyboards 7 of the method's rules says so: a picture that needs smaller text has too much text, so show fewer words or show a part of the object larger. The default theme draws the kicker, the docked heading and the docked chapter number at 28 (they were 20, 24 and 16).
- 5847e18: `theme.music.track` is required for a video with music (#1629): there is no default track, and a video with music and no track is the error `track-missing`. The tracks are `"major-107"`, `"major-125"` and `"minor-94"`. `"major-107"` is aula's original music (D major, D A Bm G, 107 BPM), the only music of aula 0.33.0 and older; `"major-125"` and `"minor-94"` are new in this release. When you upgrade, set the track that your videos should keep in the repository's theme: `m.mergeTheme(method(), { music: { track: "major-107" } })` keeps the music of aula 0.33.0.
- 451a700: The music has two new tracks, each with its own key, tempo and chords (#1379): `"major-125"` (F major, 125 BPM) and `"minor-94"` (E minor, 93.75 BPM). The theme picks the track with a new group, `theme.music.track`: a kit, a series or a video sets it in its theme part (`theme: { music: { track: "minor-94" } }`). The seed of `AulaVideo({ music: { seed } })` still picks the takes, now in the track. A track that aula does not have is the error `track-unknown`. The track is fixed when the video is built; the player has no setting for it. `pickBed(track, seed)` and `bedName(track, files)` take the track, and the name of a bed starts with it (`major-125: pulse-2 piano-0 …`), so `music-same-bed` compares beds of one track only.
- 247468e: The types of `@beff/aula` are one `.d.ts` file for each module, not one large file. Hover in the editor now shows the documentation of each name of `m` (`m.theme`, `m.card`, `m.Text`, `m.FadeIn`, …). Each type that a hover shows can be imported: `Diagnostic`, `Narration`, `ChapterText` and the other types of the results are exports of `@beff/aula`, and the type of each Mobject is `m.Mobject`. The types work with the `lib` of es2022 and no `@types/node`.
- da6791d: The packages are split by area (#1531). `@beff/aula` has the sources of the authoring API, and two entries: `.` and `./node`. `./node` has the Vite plugin of the imported files (`aulaFiles`), which was `@beff/aula/vite`. `@beff/aula/vitest` is gone: a kit's Vitest setup file awaits `loadEngine()` of `@beff/aula` itself. `@beff/aula` also exports the chapter runs (`readChapter`, `checkChapter`, `renderChapter`, …), which the `aula` command uses.
- 34228e3: aula now requires Node 26. In Node 24 (V8 13.6), a worker thread of the pool that tiers up a WebAssembly import wrapper could free a wrapper that the code GC had already freed, and the process died with SIGTRAP (`Check failed: jit_page_->allocations_.erase(addr) == 1`). The V8 14.6 of Node 26 has a new wrapper cache without this defect. When `node --version` is older, put Node 26 first on `PATH`: `export PATH="$(dirname "$(npx -y node@26 -p process.execPath)"):$PATH"`.
- 591941a: A capability is I/O (ADR 19). The bag of a run holds `assets` (aula's own files), `clock` and `runStorage` (the values of one run, in memory) in place of the engine getters and the `lazies` scope. `engine`, `g2p`, `tagger` and `sampler` are plain functions of the bag that keep their value with `once`. `nodeEngine()` of `@beff/aula/node` is async: `await using run = await videoRun(await nodeEngine())`.
- 421b677: Spanish is the language `"es"` (#1590): the `language` of `aula.json`, `NarrationLanguage` and `aula tokens --language es`. `"es-419"` is no longer a language of aula. The voice gives the accent, as in English.
- 0e05cf1: `videoRun` takes MathJax as a capability, `tex`, next to `getEngine`. `nodeEngine()` of `@beff/aula/node` gives both, so `await using run = await videoRun(await nodeEngine())` does not change. A bag of your own adds `tex: nodeEngine().tex`. MathJax still loads at the first formula.
- eba6ed9: A new timed warning of the method, `text-brief`: a text that is on screen for less than its reading time (2 s and 0.2 s for each word, or 3 s and 0.2 s for each word from 10 words, over the words of all the texts of its move). Each `TimedMove` gives the texts that it shows, with their words and their seconds on screen.
- 2812f84: The thumbnail of a video is a module of its own: `AulaVideo({ thumbnail: () => import("./thumbnail.ts") })`, and the module exports `AulaThumbnail((theme) => mobject)`. The bundle of a site is split at each `import()` into files in `code/`.
- 365f19d: The aula command says when aula is out of date. `check`, `timeline`, `preview`, `export`, `site` and `web` print one line on stderr while a newer `@beff/aula-cli` is on npm: `aula 0.33.0 is out of date: 0.35.0 is the latest. Update the three aula packages and read their changelogs.` The command asks the npm registry at most once a day, with no wait, and keeps the answer in `node_modules/.cache/aula/update.json`. The aula-video skill and the new "Update aula" section of METHOD.md tell the agent how to update.
- e6fa20b: When `@beff/aula`, `@beff/aula-cli` and `@beff/aula-method` have different versions, each `aula` command stops with `version-mismatch`. The error gives the three versions and a `pnpm add` hint. `--help` and `--version` still print.
- a5753c9: A test opens its aula run itself: `await using run = await videoRun(await nodeEngine())`, with `videoRun` from `@beff/aula` and `nodeEngine` from `@beff/aula/node`. `videoRun` takes a DIY capability bag (`Capabilities<EngineCapability>`): `@beff/aula` now depends on `@beff/diy` and exports the types `EngineCapability` and `EngineClient` (what `getEngine` gives). The setup module `@beff/aula/vitest` is removed: delete its `setupFiles` line from your Vitest config. An `m.*` call outside a run is an error that names `videoRun`. The accent-contrast check of a theme runs when the video is resolved, not when `AulaVideo` is called.
- 3313402: The narration languages and the voices are one registry in Rust, which the engine gives as its catalog (`site.catalog()`, `site.voiceFiles`, `site.runVoice`). TypeScript has no table of its own: `NARRATORS`, `VOICES`, `NARRATION_LANGUAGES`, `speaks` and `CHUNK_WORDS` are gone. `Voice` is the record of a voice in the catalog (id, name, gender, locale, license, files), and a narrator is its id, a `string`. Read a voice with `catalogVoice(catalog, id)` and a language with `catalogLanguage(catalog, language)`. The `NarrationLanguage` of the code is `"en" | "pt-br" | "es"`; `aula.json` keeps `"en"`, `"pt-BR"` and `"es"`. A wrong `language` in `aula.json` is now `(language) expected one of "en", "pt-BR", "es", received: "fr"`. The site page reads the catalog from the site bundle, and its data names the aula-voice weight file and the voices of the site in its language.
- 2d87815: `warningsAreErrors` is a field of `aula.json`, not of the video code (#1652). `"warningsAreErrors": true` makes `aula check`, `aula export` and `aula site` report each warning of every video of the repository as an error. The default is false. `AulaVideo` and `AulaSeries` do not take the field. To migrate, remove `warningsAreErrors` from `AulaVideo` and `AulaSeries`, and add `"warningsAreErrors": true` to the `aula.json` of the repository.

### Patch Changes

- dc20bb5: The maths of the animations, the vector fields, the banner and the point clouds (`ApplyWave`, `SpiralIn`, `ApplyMatrix`, `pathAlongCircles`, `spiralPath`, `shapeKey`, `StreamLines`, `expand`, `spiralIn`, `PointCloudDot` and the updaters of `AnimatedBoundary` and `TracedPath`) is computed in the engine. The results are the same.
- ea74c9b: The engine owns the Manim defaults of the animation and text options, and the bindings of `m` pass each option through with no conversion. Behaviour is unchanged.
- 3e8b26d: The hover texts of `@beff/aula` no longer name issue numbers or private packages, `m` has a JSDoc, and the description of the package is one clear sentence.
- e76d72b: English captions break a block of two lines at the best grammatical boundary, not at the first place where both lines fit (#1636). The engine tags the words with the tagger of the narrator: a line does not end after an article, a preposition, a conjunction, a pronoun or a negation, and does not split a verb group, an adjective from its noun, or a first name from a last name. A break after a comma comes first, then a break before a verb, then a break before a link word, and the two lines are kept close in length. The player, the export and the SRT file get the same lines. Portuguese and Spanish captions keep the break by length for now.
- eadcbe4: Brazilian Portuguese and Spanish captions break a block of two lines at the best grammatical boundary, with the rule of the English captions and the tags of the tagger of each language. A line does not end after an article, a preposition or its contraction (`do`, `del`), a conjunction, a relative (`que`, `donde`), a pronoun, a negation or an auxiliary (`é`, `puede`), and does not split a noun from the adjective after it (`triângulo retângulo`, `lado opuesto`), a verb from its infinitive, participle or gerund (`pode crescer`, `fue dibujado`), or a first name from a last name. A line starts before a finite verb, not before an infinitive, a participle or a gerund. The tagger of the language loads at the first captions of a pt-BR or es video: in `aula check`, `aula export` and the player's build worker.
- aa62083: The captions have the look of the old player again: the medium size is 18 pixels on a picture 860 pixels high (about 2 % of its height), with the box, the padding and the radius in the same pixels, and the text is always at the normal weight. The player and `aula export` draw the same captions.
- 70419f6: The engine joins and counts the findings of a check, and writes the last diagnostics that TypeScript wrote: `cue-no-spoken`, `show-open-move`, `asset-kind`, `asset-missing`, `chapter-static-import` and the status lines of `aula export`. `aula export` checks the video once, with each open move an error, so its count line counts the open moves as errors. `aula web` prints a failed request as a diagnostic, as the other commands print an error.
- 3eb8439: `aula check` makes each value one time per run: one project lexicon for the text, order and render passes; one text pass for each chapter; the voice of the repository's language starts on one worker before the videos load, and the predicted cues run there; the cue times are kept in the `cues/` folder of the asset cache, for an install and for a checkout; a file at its place in the asset cache is not hashed again.
- 6c8c866: Remove dead code: no behaviour changes.
- bf9eb9c: The engine drops code that nothing called, with no change to what it does.
- b69763d: The engine drops four dead WIT exports, with no change to the CLI or the videos.
- add2fce: The engine reads stacks and makes the diagnostic of a thrown error, with one `caused by:` line for each cause. It also probes pictures and clips and builds the model and the texts of `aula check` and `aula timeline`. `endsSentence` of `@beff/aula` gives the engine's rule for the end of a sentence to the rules of a kit. A heading or a title that ends with `…` or `."` no longer gets an extra period. A worker that crashes reports the engine's diagnostic of its error, with its place, to the page's error screen.
- 5f38abf: Each entry (the CLI, a worker of its pool, the page, a Vitest setup) makes the engine one time, on its first use, and passes it in. The engine keeps no state of its own. `@beff/aula` exports no engine and no setter of it. `@beff/aula/vitest` gives the engine to a kit's tests.
- e59824f: Every engine call that fails with a diagnostic throws an `AulaError` with the text of the problem, also outside a run (`LabeledPolygram`, `Graph` layouts, `plotImplicitCurve`): not `Error: [object Object] (see error.payload)`.
- 18bda8e: Spanish has a part-of-speech tagger: spaCy's `es_core_news_sm` 3.8.0 (GPL-3.0), in the Rust tagger of the engine, on the same path as the pt-BR tagger. The engine loads it when it first needs Spanish tags, in the CLI and in the browser workers, from the asset cache of each. The asset host serves its weights with their license files, and `aula site --copy-assets` copies them for an es video. No package has them. A failed download stops the work.
- 9c1f201: Each tagger loads the first time the captions of its language need tags, and never before: a repository loads only the tagger of its `aula.json` language. An en or pt-BR page has no URL of the Spanish tagger, `aula web` does not serve its files there, and `aula site --copy-assets` does not copy them.
- 81fcf5a: The eSpeak NG notice in `dist/licenses/` names where to get its GPL-3.0 Corresponding Source: the build files in `crates/aula-voice-g2p/espeak/` of https://github.com/lucasavila00/aula and eSpeak NG tag 1.52.0 (commit 4870adfa25b1a32b4361592f1be8a40337c58d6c).
- 77ee235: The engine reads and writes its kept cue times and the update cache through a small synchronous `files` import. The files in `cues/` and `update.json` keep the same format, the update notice keeps the same text, and the checks of a kept cue and of the update cache run in the engine. The cue build hash is now computed by the engine.
- 834538b: The packages build and pass their checks again after the recent merges. `Chapter.starts` is
  production state again, the optional engine file system keeps the capability analyzer quiet, and
  the changed files are formatted. No API or behavior changes.
- 169d906: Fix the package build after the generated colour palette added a declaration folder: the
  build is idempotent and rewrites the palette declaration's engine import to the packaged
  declarations. No API or behavior changes.
- 87e016c: Fix the package build and the internal option type names. The package declarations now name
  their relative imports with `.js`, so the generated colour palette declaration has a shipped
  loader, and the hand-written shape style and angle option types no longer mirror WIT type names
  while `m` keeps `StyleOptions` and `AngleOptions`. No API or behavior changes.
- 251801a: Fix the package declarations and static checks. The vector field range type no longer mirrors the
  engine's WIT `field-range` name while `m` keeps `FieldRange`, the animation module drops an unused
  import, and the engine declarations no longer carry issue numbers or a private package name in
  their comments. No API or behavior changes.
- cfe0c2d: Rename the internal shape style type so it no longer mirrors the engine's WIT
  `shape-style-options` record, while `m` keeps `StyleOptions`. No API or behavior
  changes.
- 0bf1382: Export `Either` from `@beff/aula` for the public `Assets` type, and fix the static checks, formatting and tests after the recent merges.
- 532340a: `m`'s Manim CE colour palette is now generated from `manim-ce.json` at install time; the exported colour names and values are unchanged.
- 95d81d3: The TypeScript constants of the engine and the sampler's TypeScript interface are generated at build time from the engine and its WebAssembly module. Nothing changes for a video.
- 80de993: The geometry of the graphs and tables of `m` is computed in the engine: the scales of `plot`, the grid of `plotImplicitCurve`, the antiderivative of `plotAntiderivativeGraph`, the Riemann rectangles and secant lines, the polar plane and its coordinate labels, the ranges of `BarChart`, and `Table`, `Matrix`, their grid and their cells. The results are the same.
- 3bde584: Hosted file downloads return an `Either` whose `Left` names what failed, the file and process effects of `aula install` and the repository read return `Either` values, and the error a failed download or effect shows is unchanged.
- a518a0a: The plan of `aula install` is in the engine: the package manager of the lockfiles, the `tsconfig.json` of a new folder and the links of the skills are read and planned in Rust, through the engine's `files` import. The steps, their texts and the errors stay the same. A file or a folder at the path of a link is still refused and never removed.
- b3ca643: `@beff/aula/vitest` makes the engine one time for each Vitest worker. With `isolate: false`, a second test file no longer fails with `Not a valid "Mobject" resource` on a Mobject made at a kit's import.
- 96646e5: The lazy scope of each entry is in its bag as `lazies`: `nodeEngine()` of `@beff/aula/node` gives it too.
- eb23bf7: A chapter that fails stops only itself (#1535). `aula check <folder> <chapter>` (and `timeline`, `preview`) reads and runs only the named chapters: the `timeline` of another chapter is not called, and the `other chapters:` line and the `others` field of `check --json` are gone. The diagnostic of an error that a chapter's code throws starts with `video <id>, chapter <id>: ` (the title card is chapter `title`). In `aula web`, a video with chapters that fail to read shows the diagnostics of every one of them. `aula site` and `aula export` run `aula check` first: an error (with `warningsAreErrors`, a warning too) means no output and exit 1. When a chapter of any video fails, `aula site` writes no site and prints every diagnostic. An import error of a module is Node's own error, as it is: the `stopped by an error in <chapter>` guess is gone.
- b97c992: A chapter or thumbnail module that does not build (a syntax error, an import of a file outside the repository) is an error of that part only: `aula check`, `aula web` and `aula site` report it at its chapter (`video <id>, chapter <n>: …`), and still bundle and check the other chapters and videos of the repository.
- 227e448: The engine's pronunciation lexicon keeps only words that are not names or of one subject. The names of tools, products and organizations move out, and the example kit gives `FINMA` and `esbuild` with the same readings in its theme lexicon (#1803).
- 6531ead: The lint rules `aula/no-own-error-check` and `aula/keep-cause` are on, and `aula/no-catch` allows one function of a file and reports disable comments. A new error in a catch clause or rejection handler keeps its cause. Behavior is unchanged.
- ce33602: The graph layouts of `Graph` and `DiGraph`, the curves of `plotImplicitCurve`, the label point of `LabeledPolygram`, the roots of `proportionsAlongBezierCurveForPoint`, the markup of `MarkupText`, the outline of `Brace` and the random numbers of `shuffle`, `randomColor` and the vector fields are computed in the engine. The results are the same. A `MarkupText` colour may now be any of Manim's hex forms, and a `"tree"` layout of a graph with a cycle is an error.
- 8f82808: The maths of `m` runs in the engine: the colours (`ManimColor`, `HSV`, `interpolateColor`, `colorGradient`), the Bézier helpers (`bezier`, `partialBezierPoints`, `splitBezier`, `subdivideBezier`, `bezierRemap`), the rate functions with an argument (`smooth(t, inflection)` and the others), `lineIntersection`, and the vertices of `RegularPolygon`, `Triangle`, `Star` and `Polygram`. Some results change to Manim CE's: the colour of a mobject mix or gradient truncates as Manim's `to_hex` does (black to white at 0.5 is `#7F7F7F`, not `#808080`); `colorGradient` of one colour from several is the last one; `lineIntersection` of nearly parallel lines (a cross product below 1e-12) is an error; a bad hex colour is an error with `bad-color`. The engine gives a `Polygram` its own class name.
- 570c7e8: The marching squares of `ImplicitFunction`, the curve proportions, path arcs, vector and geometry helpers of `utils.ts`, and the `smootherstep`, `smoothererstep` and `runningStart` rate functions are computed in the engine. The results are the same.
- 3145882: The geometry of the shapes of `m` (the arcs from points, `Circle.surround`, `Circle.pointAtAngle`, `ArcPolygonFromArcs`, `TangentialArc`, `Angle`, `roundCorners`, `RegularPolygram`, the grid lines of `Rectangle` and `Square`, the box of the shape matchers, `Brace` and `ArcBrace`) is computed in the engine. The results are the same.
- 464c24b: `MarkupText` with a tag that it does not take, or a tag that is not closed, throws an `AulaError` with the text of the problem again (`MarkupText: the tag <u> is not available`), not `[object Object]`.
- a68878c: The functions of the capability bag that keep their value in `runStorage` are named `get<Name>Memoized`: `getEngineMemoized`, `getEngineModulesMemoized`, `getG2pMemoized`, `getTaggerMemoized` and `getSamplerMemoized`.
- 8a7549d: `@beff/aula-method` ships the reference of aula in `reference/`: `chapters.md`, `api.md`, `kits.md`, `cli.md`, `narration.md` and `site.md`. `METHOD.md`, `RULES.md`, `REVIEW.md` and the READMEs of the three packages link to these files, not to GitHub, so an agent reads the docs of the installed version.
- e17d028: The layout and points of a `Mobject` (`arrangeInGrid`, `proportionFromPoint`, `flip`, `alignOnBorder`, `shiftOntoScreen`, `alignPoints`, `addNMoreSubmobjects`, `getSubpathSplitIndicesFromPoints` and `matchStyle`) are computed in the engine. The results are the same.
- 6945ad2: A theme part with a `narration.narrator` can be written at import again (`m.mergeTheme(theme, { narration: { narrator: "phonon/maeve" } })` in a module), with no run. The id is checked against the engine's voices when the run resolves the video: a wrong id is still `voice-unknown` at the AulaVideo call.
- 8a7549d: The hints of aula name no doc file. The hint for a missing `aula.json` gives only the file to create, the hint of a LaTeX error says "MathJax", and the hover of `camera` lists the four camera modes.
- 5d681c3: The engine keeps no narration language between calls: each text rule, chapter pass, cue and caption takes the language of its video. The CLI makes its source maps and its module hooks once, in its entry, and passes them to the commands.
- 9c04831: Ship aula's LICENSE in each package and the license texts of misaki (Apache-2.0) and spaCy (MIT) in `dist/licenses/`, and add keywords to the manifests.
- 47f4586: One step of the engine writes numbers, amounts, units, dates and times as words, for each language, before every narrator (issue #1541). aula-voice and the Phonon voices now say the same words for a cue, and no digit gets to a voice: `1.024` is "mil e vinte e quatro" and "mil veinticuatro", `3,5` is "três vírgula cinco" and "tres coma cinco" (aula-voice read both digit by digit in pt-BR and es), `R$ 3,50` is "três reais e cinquenta centavos", `1 h` is "uma hora" and "una hora", and `02/12/2026` is "dois de dezembro de dois mil e vinte e seis". English keeps misaki's number words. The Phonon runtime no longer reads numbers, currency or dates itself. Captions show the written text, as before.
- fb8807c: The engine's generated option types take `T | null | undefined`, and the bindings of `m` pass each option through with no conversion. Behaviour is unchanged.
- 0a40776: JSON is parsed through one adapter (`parseJson`) that returns a `SyntaxError` as a value; the errors a run shows are unchanged.
- 17123bc: pt-BR has a part-of-speech tagger: spaCy's `pt_core_news_sm` 3.8.0 (CC BY-SA 4.0), in the Rust tagger of the engine. The engine loads it when it first needs pt-BR tags, in the CLI and in the browser workers, from the asset cache of each. The asset host serves its weights with their license files, and `aula site --copy-assets` copies them for a pt-BR video. No package has them. A failed download stops the work.
- 4eaf792: `m` no longer writes the defaults of its animation, text-layout and point-cloud options twice. The engine owns the Manim defaults of `ApplyMatrix`, `SpiralIn`, `SpinInFromNothing` and `ApplyWave`. Behaviour is unchanged.
- 0c0f3e6: The remaining option defaults of the geometry, shape, brace and mobject helpers of `m` are applied in the engine or declared once in TypeScript. The results are the same.
- 1ffcf66: The engine owns the remaining Manim defaults of the graphs, tables and vector fields: the graph layouts, the implicit grid, Riemann sum samples and rectangles, the antiderivative and secant group, parallel line shifts, the polar plane ratio, matrices and tables, the vectorized gradient opacity and stream lines. The wrappers of `m` pass their options through, and local defaults are written once. Behaviour is unchanged.
- d832696: The once-values of the voices, the worker pool, the stems, the clip files and the stage of a rule are lazies of their owner's scope: a failure is kept, with no retry. `randomColor` starts from seed 0 in each run.
- 9a3fa3d: The speed warp of `ChangeSpeed`, the `ImplicitFunction` sample grid, the sub-animation clocks of `Animation.getSubAlpha` and the points of `Mobject.applyMatrix` are computed in the engine. Behaviour is unchanged.
- 5972814: `@beff/aula` no longer depends on `mathjax-full`: no file of the package imported it (#1593). An install is 8 packages and 53.7 MB smaller, and npm no longer warns that `mathjax-full` is deprecated.
- 18a5816: The engine owns the Manim defaults of the optional settings of `NumberLine`, `Brace` and `ArcBrace`, and the bindings of `m` pass those options through. `Table`, `Matrix`, `Brace` and `StreamLines` no longer repeat their option defaults. Behaviour is unchanged.
- 30faae3: The plan of `aula check`, `aula preview` and `aula export` is in the engine: the videos of a run, the stills and the card frame, the contact sheets, the export steps and the ffmpeg arguments, and the slide text. The stills, the sheets and the exported video are the same. `theme.picture.background` must be a colour `#RRGGBB`. The slide text breaks its lines by their measured width.
- 8980c6b: `@beff/aula` exports the type `RunStorage`, which `RunStorageCapability` shows, and names the layout options of `m.Graph` `GraphLayoutOptions`. The Phonon voices of one run share one model and its queue of sounds: two cues of a voice at the same time no longer mix their sounds. A worker of the page asks for the files of aula by their file names, so a page and a worker of two builds share them.
- a1d6e35: The packages ship the license texts of the Rust crates compiled into the engine wasm (#1609): `dist/licenses/rust-crates-LICENSES.txt` has each crate's name, version, license and license files. `aula site` writes the same file into `third-party-licenses/` of each site.
- 837b1a2: `m.RandomColorGenerator(seed)` and `m.randomColor()` pick from the palette names in sorted order everywhere. Before, a test runner that kept the order of the source file picked other colours than Node and the browser for the same seed.
- 294b569: A wrong `theme.narration.narrator` of an AulaSeries or an AulaLibrary is `voice-unknown` at its call again: the run checks it when it resolves the videos, as it does for an AulaVideo. The type of the options of `checkChapter` is `ChapterCheckOptions`.
- 6bd4688: Each site keeps its own player settings (#1528). Every aula site of one origin (for example `/aula/en/`, `/aula/pt-br/` and `/aula/es/` on one host) shared one key for each setting in `localStorage`, so a voice picked on the English site (Hugh) showed on the Portuguese site, where it does not speak, and the captions, the speed, the pauses, the music mix and the mode of one site showed on every other. Each key now has the path of the site's root before it: `/aula/en/aula.narrator`, `/aula/en/aula.mode`, and so on, for the app and for the splash script that sets the mode before the first paint. The flag in `sessionStorage` that stops a second isolation reload in a tab is kept per site in the same way, so a tab that moves from one site of the origin to another no longer shows the "not cross-origin isolated" error on the second site. The keys with no path are no longer read: a viewer picks the settings again once on each site. A kept voice that does not speak the language of the repository is ignored, and a picked voice that does not speak the language of the video is an error instead of a quiet fallback.
- 2a4e0b3: The option defaults of the shape constructors of `m` are applied in the engine. The results are the same.
- a8bed4f: The packages no longer ship the engine's JS glue on its own (it is in the bundle) or in the source map, and the wasm files have no `name` section and no path of the build machine.
- 9be203a: The engine makes every path of a site: the page of each view of each video and series, the Markdown file of a video, the name of the site bundle and the URL of each hosted file (`<sha256>/<file>` of its host). `aula site` and `aula web` write them into the site bundle and the page reads them from there, so the page of a video whose id has a space or a `#` and its Markdown link use the same path. `aula web` sends the isolation headers that the engine gives, the same that the service worker of a static site adds.
- 3d0b6b8: `sentence-too-long` now says that it counts spoken words (the words after the lexicon and `pronounce`, with each number as its words), and names each written word that counts as more than one: `has 23 spoken words ("CPM" is 3); a sentence has at most 22 spoken words` (issue #1537).
- 2d3712f: `@beff/aula` exports the types `Still`, `StillEmbed` and `ParagraphView`. `DrawnTimeline` shows them, so a video can now name them.
- 0d9b31d: The theme part check gives its problems as diagnostics (`themePartProblems`), the narrator's dropped cue is `null`, and a theme specifier resolves as an `Either` whose reason an unresolved theme shows.
- b22720b: The kept cue times of the narration are the engine's own kept timing type in `aula-voice`, with no copy between the narrator and the engine. The cue cache files and the times of `aula check` are the same.

## 0.33.0

### Minor Changes

- 156da68: Spanish narration (es-419) (#1418): a repository whose `aula.json` has `"language": "es-419"` is tokenized with eSpeak NG `es-419` through a port of misaki's `EspeakG2P`, then Kokoro's token table (`aula tokens --language es-419`). "cielo, zapato, lluvia" gives `sjˈelo, sapˈato, ʝˈuβja`: no /θ/, and /ʝ/ for `ll`. The Spanish lexicon rules read units after a number, symbols alone, file names, powers, amounts in dollars and percents as Spanish words, with decimals written with a comma and thousands with a point; no English rule runs. There is no bare `es` language and no Spain voice. The `aula/aula` weights for es-419, the example repository and the method limits are follow-ups.
- ab16e46: Latin American Spanish narration (es-419) (#1418, #1440): a repository whose `aula.json` has `"language": "es-419"` speaks with its own aula-voice model (release v0.0.1-es-419, trained on Kokoro `ef_dora`), never with the English one. The player shows its text in Spanish, and the subtitle track of `aula export` is `spa`. The estimate speaks 16.0 characters a second. `fast-chapter` is 165 words a minute and `long-paragraph` 40 words for an es-419 repository, as for pt-BR. The 25 Phonon 40M es voices (CC BY-NC 4.0, non-commercial: they show the notice) speak es-419 videos: the `es-mx` voices first, then the `es-es` voices. `fixtures/language-es` is the example repository.
- 474f50d: No default parameters outside the Manim CE API (#1469): the lint rule `aula/no-default-parameters` is an error, and every parameter outside the `m` surface now requires its argument explicitly. The exported functions that had a default now require that argument: `paragraph(notes, options)`, `bundleWorkspace(bundler, tree, name, entry)`, the `options` of `checkChapter`, `readChapter`, `renderScene`, `checkFonts`, `checkLexicon` and `checkTitle`, the `lexicon` of `phonemize`, `phonemizePtBr`, `phonemizeEs`, `phonemizeMany` and `phonemizeWithUnknowns`, the `host` of `definedAt`, and the language strings of the web app (`showCrash`/`showStale` `strings`, `siteRouter` `history`, the splash `rows`/`status` strings). Pass the former default explicitly (`{}`, `uiStrings("en")`, `"index.ts"`, …). The `m` API itself keeps Manim CE's defaults exactly.
- ca25a38: Public API parameter defaults restored after #1499 (#1469): `paragraph(notes = {}, options = {})` takes no argument or only its notes again (`paragraph()`, `paragraph(notes)`), as it did before #1499, and the Manim method `alignOnBorder(direction, buff = MED_LARGE_BUFF)` takes its `MED_LARGE_BUFF` default again. Calls that pass the former defaults explicitly (`paragraph({}, {})`, `alignOnBorder(direction, buff)`) keep working unchanged. Defaults inside the engine stay strict: only this published surface (the `@beff/aula` entry and the `m` Manim API) regains defaults.
- 8b7aff2: A video is derived from its inputs in one place (#1461). `AulaVideo` and `AulaSeries` keep only what their author wrote: a video's `theme` is its own theme part. Its complete theme, its voice and its language are derived in one place, from it and the inputs of the run: the repository's theme and language, the viewer's pick or `--voice`, and `--notice`. A change of any input resolves the video again, so nothing that depends on it stays stale. The non-commercial voice notice follows the voice that speaks (#1460): a pick of a Phonon 40M voice in the player shows it, and it comes first, before the video's own notice.
- 24d6f80: One nullish value (#1466): `null` and `undefined` mean the same absent value everywhere in the engine's types. A type that allows absent now allows both spellings (`T | null | undefined`, and `x?: T | null | undefined` for an optional field), checks against absent are `== null` / `!= null`, and an optional method signature is an optional function-valued property (`foo?: ((args) => Ret) | null | undefined`), which the old method form cannot carry. This is a minor change for a 0.x package: values that were accepted still are, but an implementation of an engine interface must now accept `null` where it accepted only `undefined`, and declare an optional method as a property. The music bed of a build (`musicBed`) used the two spellings for two states — no music, and stems still loading — so it is now a tagged union (`none` / `loading` / `ready`); the title card's chapter text in `previewJobs` likewise reads its state from the chapter index. Well-formed videos behave as before.

### Patch Changes

- 92c7424: Back to the article now gives its exact scroll back even when the layout settles after the restore. The chase added for #1443 stopped as soon as the saved scroll was first reached: if the document was still settling then — the article's text arriving with the build — the browser could move the scroll again afterwards (clamping it to a still shorter maximum, or anchoring it to content that moved), and nothing applied the target again, so Back from the player could leave the reader at a fractional position short of their place in Firefox. The router now keeps applying the exact saved scroll whenever the document changes size, until the reader scrolls (a wheel, a touch, a key, a pointer, or a scrollbar drag still cancels the chase at once) or navigates away; a scroll the layout itself moved the browser by is corrected, not taken for the reader's. A reload of the entry being restored no longer overwrites its saved scroll with the still-clamped transient.
- 9e8cc86: Outside data is parsed with Beff in the web app, in one error of its failures, instead of hand-written field checks with silent defaults (#1450): the hosts of a built page are parsed with `Parsers.Hosts` of `@beff/aula-bundle`, so a wrong-typed optional `voicePt` or `language` is an error at page load instead of a silent omission (an absent one still means no pt-BR host and English); and the site bundle a host serves is parsed as one `SiteBundleJson` (its `Right` with each video's `views` among `VIEWS`, its `Left` diagnostics in full), so a bundle that does not parse still throws `StaleBundleError` and reloads the page, now naming the parser's failure path. A diagnostic the build worker shows is read as its type, with the text it wrote on it. Well-formed pages and bundles behave as before.
- a54075d: The scene trace is read as its type (#1450): `drawScene` no longer gates the trace JSON that aula wrote in the same run with a hand-written array check.
- b74afab: No page assumes English any more (#1459 follow-up): the `language` of a repository's `aula.json` is required declared data end to end — `aula site`/`aula web` always write it into the page's hosts element, `Parsers.Hosts` requires it (a page whose hosts lack a `language`, or give one outside `"en" | "pt-BR" | "es-419"`, fails at load with the one Beff-failures error instead of silently showing English), and the app, the splash generation and every helper take the declared language as a required argument. A language with no catalog (today `"es-419"`) still shows the English reference catalog by the i18n resolver's fallback; that fallback is the catalog mechanics, not a page-language assumption. Sites and pages built by this version declare their language explicitly and behave as before.
- cacee0e: The notes data is no longer English-only (#1462): a pt-BR or es-419 cue gets its cue phonemes from its own pipe (the whole cue and each word alone, through `phonemizePtBr`/`phonemizeEs`), and `unclearWords`/`unclearWordsFrom` take the same path in every language. The ambiguous list remains English data and reads English only; a localized pipe has no dictionary for a word to miss, because eSpeak NG reads each word by its rules. English readings and notes are unchanged.
- 277ddcf: Back to a view now gives its exact scroll back also when the document grows in the same frame as the restore's first applies. The scroll chase verified each apply's landing by overwriting the document size it had applied at, and then waited for a resize or scroll event to correct a landing the settling layout had moved: if the document grew during that very frame (the article's side column or text settling after the route rendered), the browser clamped the apply to the shorter maximum, the landing frame recorded the grown size as already seen, and no further event was guaranteed — a layout-driven scroll event could then be taken for the reader's scrollbar drag and end the chase, leaving Back short of the reader's place (a Playwright trace caught it 106 px short, title steady at the clamped place). Each apply now verifies its landing against the size it applied at: a grown document or a scroll the layout moved under the apply is corrected at once, a landing at the shorter document's maximum waits for it to grow, and the reader's own scroll (a wheel, a touch, a key, a pointer, or a scrollbar drag) still ends the chase at once.
- 51bb739: The web app caps its narrator pools at 2 workers (#1517): aula-voice cues run on at most 2 workers of the page's pool and Phonon cues on at most 2 Phonon workers, whatever the cores (and fewer on a small machine, never none). Before, a page on a many-core machine started a narrator worker for nearly every core, each with its own copy of the model, competing with the page's own thread, the render worker and the audio worklet while a chapter played. The CLI keeps its own pool size.
- f8993e7: The web app's own text now follows the `language` of the repository's `aula.json` (#1459): a `"pt-BR"` repository shows the player controls and loading waits, the settings menu and its dialogs, the side column and the slides, the splash, and the error and stale-page screens in Brazilian Portuguese (visible text, `aria-label`s and tooltips alike), and an `"en"` repository shows the English text exactly as before. The strings live in one catalog per language (`ui-catalog/` of `@beff/aula-video`, the English catalog defining the key set), resolved by the one `uiStrings` entry point with an exact → base subtag → English fallback, so an unregistered language or a missing key shows English; interpolations are `{param}` templates and plurals use `Intl.PluralRules`. Adding a language is one catalog module and one registry entry. The descriptions of the voices, the bug report and messages code throws keep their English text.

## 0.32.0

### Minor Changes

- 3c42e96: `aula.json` requires `language` (#1449): `"en"` or `"pt-BR"`, as in `{ "entry": "./index.ts", "theme": "./theme.ts", "language": "en" }`. English is `"en"`: it covers the British and the American voices. A missing `language`, a field that is not in the format, or a value of the wrong type is `bad-aula-json`, with the error of the format.
- 3c42e96: Brazilian Portuguese gets the 12 Phonon 40M voices (#1438), for example `phonon/debora`. They are CC BY-NC 4.0, so they are non-commercial: a video narrated with one shows the notice "Voice: Phonon 40M by Gradium (CC BY-NC 4.0). Not for commercial use." on every frame, on its pages and in the MP4 metadata of `aula export`. No theme part and no `--notice` removes it. The player's dialog marks these voices "non-commercial". Each Phonon voice speaks only the language of its model (`speaks`), and a voice of another language is `voice-language`. English does not change: every English voice is Apache-2.0 and free for any use.
- 16542f8: Brazilian Portuguese narration (#1429): a repository whose `aula.json` has `"language": "pt-BR"` is checked, previewed, exported and played in Brazilian Portuguese. `aula/aula` speaks it with the aula-voice model of pt-BR (release v0.0.1-pt-br, distilled from Kokoro's `pf_dora`), read by eSpeak NG `pt-br` through misaki's `EspeakG2P` with aula's Portuguese lexicon rules (units after a number, symbols alone, file names, powers, amounts in reais and percents; no English rule runs). Its durations time `check`, `timeline` and `preview` as English does, `export` writes `por` on the subtitle track, and the example repository `examples/language-pt-br/` shows it. The method's limits for pt-BR are 165 words a minute and 40 words a paragraph (given in the repository's `theme.ts`); the estimate speaks 15.7 characters a second.

### Patch Changes

- b6ebecc: Back (and Forward) to a view now gives its scroll back in full. TanStack's restoration applied the saved scroll once, when the route rendered: if the document was then still shorter than its final height — the article's text arrives with the build, fonts and stills settle after — the browser clamped the scroll to the shorter maximum and the rest was lost, so Back from the player could leave the reader short of their place. The router now also keeps each entry's scroll as it leaves it and applies the target again as the document grows, until it is reached; a manual scroll cancels the chase at once, so the reader's place always wins.

## 0.31.0

### Minor Changes

- d9fa965: Rename a chapter's `rows` to `timeline` (#1419): `AulaChapter({ rows })` is now `AulaChapter({ timeline })`, with no alias for the old name — a chapter that gives `rows` is an error (`AulaChapter: a chapter has no field rows`), so rename the field in each chapter module. The type `Row` is now `TimelineItem` (`SayRow` is `SayTimelineItem`), the items of a chapter in time order are its timeline, and `aula timeline --json` gives each chapter's `items` instead of `rows`. Finding and error messages say item and timeline instead of row.
- be961ea: `aula tokens --language pt-BR` gives Kokoro v1.0's token ids for Brazilian Portuguese: eSpeak NG `pt-br` through misaki 0.9.4 `EspeakG2P`, with the version left unset, then the same batches and the same token table as the British path. The flag takes no folder. With no `--language`, the tokens stay the British ones. It runs in the engine, with the eSpeak NG component. It needs no Python (#1422).

## 0.30.0

### Minor Changes

- ccb1c2d: An opt-in base theme of the method (#1402): `AulaVideo` and `AulaSeries` take a `base`, a part of a theme laid over `m.theme` and under the `theme` parts (the nearest `base` applies), and `@beff/aula-method` exports `method(config?)`, the base theme of the method (its style values and its rules, configured ESLint-style with `config.rules`). A part that gives `ruleSet` now adds its rules to the parts before it, nearest part winning per rule id, instead of replacing the whole list. `aula check` warns `theme-no-base` when no base applies to a video (`base: {}` uses only the core). `rules` stays exported for a project that builds its own base theme.
- bf20979: The style rules of `aula check` move out of the core into `@beff/aula-method` (#1392). The core holds no style rule: it gives read-only facts (the stage after each animation, with measured boxes and a spatial query, the text of each paragraph and chapter, the narrator's clock of each move and paragraph, the videos of the folder) and calls the hooks of the rules of the theme, `theme.ruleSet` (`Rule`, `Hooks` and the fact types are exported from `@beff/aula`). `rules` of `@beff/aula-method` has every rule that was in the engine, with the same codes, messages and hints; a kit gives them in the `ruleSet` of its theme, and adds its own rules on the same API. `paragraph(notes, check)` loses its `check`, and `Check`, `Finding`, `CheckedParagraph`, `CheckedChapter` and `Screen` are removed: a paragraph check is now a rule with a `paragraph` hook. A video whose theme gives no rules gets no style finding. A rule that throws is an error (`rule-threw`).
- bf5ac3c: `AulaVideo` and `AulaSeries` take `warningsAreErrors` (#1409): when the resolved value is `true` (the video's own, else the nearest series above it), `aula check` reports each warning of the video as an error — a finding of a rule of the theme or of a kit (`s.warn`) prints as `error[<code>]`, counts as an error in the count line (`--json` gives `severity: "error"`) and makes the exit code 1. A note is not a warning and does not change, a rule that is off gives no finding, and `timeline`, `preview` and `export` keep the warnings as warnings. The default is false.

### Patch Changes

- b62d451: Each package ships its `CHANGELOG.md` in its tarball, so a bump finds the release notes in `node_modules`, and each README has an Upgrading section that points to it (#1401, #1399). The entries of 0.28.0 and 0.29.0 now also state the migration for `caption-overlap` (move each flagged text above y −2, Pictures 12), for `layout-contrast` (use a colour with a contrast of 4.5:1 or more on its background) and for the removal of `--voice` from `check`, `timeline` and `preview` (remove it from each script that passes it to those commands).
- 63e601c: `FadeIn` reveals a mobject built hidden: a member at opacity 0 (`setOpacity(0)`) now ends the fade at full opacity instead of staying invisible (#1403). A mobject at any opacity above 0 ends at its own opacity, as in Manim: a hollow shape stays hollow and a shape at opacity 0.5 ends at 0.5.
- 885e078: `FadeIn` reveals only a mobject built hidden as a whole (#1403): a visible composite now ends exactly as built, so members hidden inside it (a label hidden in place, an outline counterpart at opacity 0, a subgroup not drawn) stay hidden, as in Manim. Fading a balance sheet in no longer turns its outline counterparts into opaque fills or draws its hidden labels. The per-member reveal of #1407 is narrowed to the fully hidden target; to reveal one hidden part, fade that part in itself.
- 7165121: Layout findings quote a text as written, with its spaces (#1400): `caption-overlap`, `layout-contrast`, `layout-shape` and the other findings that quote a text now show e.g. `"rows never change; old rows stay"` instead of `"rowsneverchange;oldrowsstay"`, so the quoted text can be found in the source.
- 74cc3fa: The music bed has an arc of instruments across the chapters: the pad and the bass play in every chapter, the pulse joins from a quarter of the way through the video, and the piano from half way. A video of one chapter plays all four. Each instrument keeps its level, its duck and the level of the bed in each set, so no set gets more gain: the bed starts up to 1.3 LU quieter and comes up to the level it has today in the second half of the video. An instrument that enters comes in with the crossfade of 2 seconds between the two chapters, with no fade of its own. The API does not change.

## 0.29.0

### Minor Changes

- 1ba872e: `aula check`, `aula timeline` and `aula preview` time the narration only with the durations of aula-voice (#1384), as `aula check` already did (#1362): they make no audio, run no Phonon and do not read the narrator of the theme, so their result no longer changes with the voice of a run. `--voice` is removed from `check`, `timeline` and `preview`; only `aula export` keeps `--voice`, the narrator of the theme and the clock of the audio. The predicted clock is close to the clock of the sound (the largest cue-length difference over the paragraphs of `projects/` is 0.39 s), so a timing finding near a limit can move by the difference. Remove `--voice` from each script that passes it to `check`, `timeline` or `preview`.

### Patch Changes

- 3897f38: `aula check` gives the provider notes for the two providers in each run (#1385): a word with phonemes and no `say` gets a note for `phonon`, and a word with a reading only for `phonon` gets a note for `aula`, whatever the voice of the run. Before, only the provider of the voice of the run got its notes.
- 8a8a722: `aula check` warns `layout-contrast` when a text has a contrast below 4.5:1 on its background (#1387): after each move, each visible text (the chrome included) is measured against the frame background and the filled regions drawn under it that cover it, mixed in draw order; a text over a picture is not checked. A fade or colour change that passes through low contrast mid-move is not flagged. To fix a warning, use a colour with a contrast of 4.5:1 or more on its background.
- 5a82936: The side column of the page (#1393) shows the playlist box first, above the title block of the video: the series, then the video, then the errors, the tab bar and the panel, in each layout. In the narrow, medium and short layouts the side column follows the player, so the playlist box comes directly after the player. The playlist box itself does not change. Patch, as in #1345: a user-visible change of the page, which the published packages ship.

## 0.28.0

### Minor Changes

- b981c0a: Caption band (#1356): the bottom quarter of the frame (y below −2), where captions show. `aula check` warns `caption-overlap` when a text of the content is in the band after a move (a text in the notice band gets only `notice-overlap`, and a text out of the safe area only `layout-frame`; a shape in the band is no finding). `aula preview` draws the top of the band as a thin amber dashed line. Captions are always at the bottom: `theme.captions.position` is removed, and the web player loses the Caption position setting (`aula.captions.position`); a stored value is ignored. The method gains Pictures 12. To upgrade, move each text that `aula check` flags with `caption-overlap` above y −2 (Pictures 12).
- 4c0dcd7: `aula check` times the cues with aula-voice's duration predictor only (#1362): no Phonon, no frame transformers and no sound head run, and no sound is made, whatever the voice of the run. A check of a whole series is therefore fast, also with an empty cache. `aula timeline` and `aula preview` keep the clock of the sound, and `export`, `aula web` and `aula site` keep their narration. The predicted clock is close to the clock of the sound, so a timing finding of `check` near a limit can move by the difference.
- 4ce748f: No voice fallback in the player (#1315): a page that is not cross-origin isolated after its one isolation reload now shows the error screen ("This page is not cross-origin isolated, so the voices cannot run.") with a Reload button, and plays nothing, instead of playing each video with aula-voice. On a page that plays, the Narrator row always shows with each voice of the table, a kept `aula.narrator` pick is never deleted because of a load failure, and a picked voice whose download fails stops the app with the error screen instead of keeping the voice that played.
- b6a1c4f: A picture file that does not decode is now an error in the player, the article stills and the slides (#1326), instead of a frame, PNG or slide with the picture silently missing: the render task fails with the decode message (for example `picture 0: PNG: …`), and the page shows it on the error screen.
- cb245ac: Slides (#1349): a paragraph slide's text now keeps at least 1 unit of margin at each side of the frame even at a camera push-in's most, and every paragraph slide of a video uses one text size, computed once from its longest paragraph — the text no longer almost touches the frame's edges or jumps in size from one slide to the next.
- c0a0530: Slides (#1324): a click into a new chapter moves the current dot at once, steps from the target slide instead of the painted one (no more landing two slides ahead from a second click), and shows the player's loading indicator ("Drawing chapter <n>…") while the chapter draws. The chapters before and after a settled slide are asked for ahead of time, and a chapter's scene now goes from the build worker straight to the render worker, so no chapter bytes cross the page's thread.

### Patch Changes

- 0a388dc: The article of a video with a notice (#1345) shows the notice on the screen, not only in a print: as a bordered box across the article column, at the top of the article before its first heading, in the same note text style as the notice of the title block. The notice of the title block stays, and a print of the article shows the notice once, at the top.
- b56d5bf: `aula check` on a series now prints each video's result as it finishes, headed on stderr by `checked N/M <id>, <time>` with that video's time, instead of holding every result back until the videos before it in the series finish. A skipped draft prints its skip line at once, with `skipped N/M <id>, <time>`, instead of in one late burst that looked like minutes of work. The final summary (how many passed, failed and were skipped, and the total time) and the exit code are unchanged (#1367).
- 886a0d8: A missing or unplayable `embed` clip no longer becomes a silent poster frame (#1327): a clip file with no bytes at its path, a media `error` the browser cannot decode past, and a `play()` rejection other than the abort the page's own pause or seek caused each show the page's error once, naming the clip file, and the page asks `play()` no more for that clip instead of retrying it each frame. A `play()` the page's own pause or seek interrupted while it loaded is asked again on the next frame, with no error shown.
- 3969bb3: A weight-file header whose JSON string has a lone `\u` surrogate escape now fails with "bad \u escape" instead of silently reading a replacement character (#1331). A valid surrogate pair reads as its character.
- bf1af41: The notice of a video in its Markdown and in `llms.txt` is marked as a notice (#1346, #1347): `aula site` writes `<video>/index.md` starting with a YAML front matter block (`title:` and `notice:`, each a double-quoted string) before the `#` title when the video has a notice, and no front matter when it has none — no bare first line. In `llms.txt`, a notice that every video shares is written once as a `> Notice: …` blockquote under the site title with nothing after the links; when the notices differ, each video that has one has `: Notice: …` after its link, so it is not read as the description of the link.
- 03d501a: A character that no font of a text has a glyph for is now an error (`layout-glyph`), not a warning (#1330): `aula check` reports it and exits non-zero, and `aula export` stops at the check instead of shipping a box. The other layout findings (tiny text, overlap, safe area) stay warnings.
- 07867e6: Slides (#1355): on the slides page, Left and Right now step the slides wherever the focus is in the app — on Next, Previous, a progress dot, a Chapters-list link, a tab, a select or the body — including right after clicking one of those controls, with no other click needed. The one exception is a text field (`input` of a text type, `textarea`, `[contenteditable]`), where Left and Right move the caret and the slides do not move. Home and End keep their rule: they walk the slides only when the focus is not in a link or a button.
- 291b25a: Slides (#1348): on the last slide of a video the round Next button (›) is now disabled, as it is on the last slide of the last video, instead of a link to the next video's slides. The slides never go on to the next video; the viewer chooses another video with the playlist box of the side column, as in the article.
- 9060ba9: The notice of a video ([#1344](https://github.com/lucasavila00/aula/issues/1344)): it now shows on every slide and every still, not only with the chrome on the title and chapter cards. The engine draws the notice apart from the chrome, so a paragraph slide, a frame of a move between slides and a still of the article carry it in the same band at the bottom edge of the picture, as the video does. A video with no notice draws no band and no text there, as before.
- b16c3d9: A title reading that the narrator cannot read now fails the narration script with that error (#1329), in the player and in export, instead of speaking the title word as written or dropping it.

## 0.27.0

### Minor Changes

- 2e1ec32: A notice on every frame of a video ([#1319](https://github.com/lucasavila00/aula/issues/1319)): `theme.picture.notice`, a short text that says who can see the video, such as `"Confidential — do not share"`. A kit, a series or a video sets it in its theme: `theme: { picture: { notice: "Confidential — do not share" } }`. The value is a text, `{ text }` or `false`; `false` in the theme of a video removes the notice of its series. The default is no notice.

  - The engine draws the text on every frame, the title card and the chapter cards too, in a band 0.4 units high at the bottom edge of the frame: at the left, in the `docked` colour at `numberSize`. So `aula web`, `aula site`, `aula preview` and `aula export` show it.
  - The content stays above the band. With a notice, `toEdge` and `toCorner` take the top of the band as the bottom edge of the frame, and `aula check` warns at content in the band (`notice-overlap`). The guide of `aula preview` ends above the band, and a clip of an `embed` fits above it.
  - The page shows the text in the title block, under the title of the video. The article has it at its top in a print, `index.md` has it as its first line, and `llms.txt` after the link of the video.
  - `aula export --notice "<text>"` gives the file that text in place of the notice of the theme. No option removes a notice. The MP4 of a video with a notice has the text in its `comment` and `copyright` tags.

  A notice is a visible mark: a person can crop it out of a copy. The access to a video stays the job of the host.

- aa1272c: The slides page (#1313) has one control row under the frame: a round Previous button, one progress dot for each slide grouped by chapter (the current dot filled and larger, the dots before it in the accent, the dots after it grey; each dot is a button named for its slide, and a click goes to that slide), and a round Next button. The dots replace the slide count, and on a phone only the current chapter's dots show, flanked by the neighbouring chapter numbers. The "Play this paragraph in the video" link is gone: the view switch already goes to the video.
- 46fd228: Slides: a paragraph slide's text now takes the chapter camera three times as far past rest as its picture (#1312, was 1.5), so in a move between two paragraph slides the text band travels clearly faster than the picture. A settled slide is unchanged.
- 29e4694: Paragraph slides now split the frame in two (#1311): the picture is scaled into the top part of the frame, and the paragraph text sits in a solid band across the bottom third, with no shadow — so no word of the text is over any part of the picture. Title and chapter slides keep their card frames.

### Patch Changes

- ca0fda8: The site bundle is `bundle-<build id>.json`, named from the entry chunk (#1314): a new `index.js` never reads an old bundle by a fixed name after a deploy. A bundle that does not decode as this build reads it shows "This page changed" with a reload button, not the error screen.

## 0.26.0

## 0.25.0

### Minor Changes

- c5ca8f6: There is no `<video>/article.json` anymore (#1283). `aula site` writes no data file of an article and `aula web` serves none: the article route reads the title, the chapter headings, the paragraphs and the theme from the loaded video, as the player does, and the loading splash stays until the video loads. A link to a section of the article (`#c<n>p<m>`) still scrolls there, also opened cold. `<video>/index.md` stays, with the same text as Markdown.
- 4a061b2: The web app paints the article stills (#1281). The build worker draws each chapter on the estimated clock of its script, and the render worker paints its stills. Each still is kept in RAM, so it is painted one time. `aula site` writes no picture files for the stills now.
- 4a061b2: The web app of `aula web` and `aula site` is one app (#1281). A move between the videos and their views (the player, the article) changes the URL and does not load the page again, so the engine and the narrator start one time. The URLs do not change: `<video>/` and `<video>/article/`, with `#c<n>` and `#c<n>p<m>` for a section of the article. A link opened cold works on any static host, with no rewrite rule: `aula site` writes the same app page at each path, and the data of each article in `<video>/article.json`. The article now needs JavaScript. It shows before the engine is ready.

  On a phone, a tablet or a short landscape window, the chapter list of the article is a part of the page: a wheel or a swipe over it scrolls the page.

- f3b7f26: A slides page for each video (#1262): `<video>/slides/`, with one slide for the title, one for each chapter and one for each paragraph — its last frame, with its text and a shadow in the same frame, painted live in the browser by the video renderer. A theme field `page.slides` (on by default) turns it off, with no Slides entry in the view switch. With it on, `aula check` gives `slide-empty` for a paragraph whose last frame has no picture.

### Patch Changes

- 4ca4a22: The MD link of the view switch (and the Markdown alternate link in the head of each page) pointed at `<video>/index.md` from the site root, so from a page below the root it landed on a doubled path (`<video>/article/<video>/index.md`) and 404ed on a deployed site. Each href is now built from the site root of its context — absolute from the router's basepath in the app, like the Video and Article links, and relative to its page (or absolute from `--base`) in the static head — so it resolves to `<video>/index.md` from the list, the player and the article alike.
- 889e7af: The stills of an article no longer show the docked heading (the chapter title and its number): each still is the picture of its paragraph alone (#1284). The player and the exported video keep the docked heading.

## 0.24.0

### Minor Changes

- 2fc505c: Article stills (#1265). The article of each video shows a picture below each paragraph's text: the last frame that shows only that paragraph's completed picture, painted in the browser by the web app when the article page loads, one still at a time in document order, with the player's engine (sampler and painter), and kept in RAM so each still is painted once. `aula site` writes only the placeholders (chapter and frame) and no picture files; `aula web` serves the same pages. The stills always come with the article (no new theme field), and no view changes yet (the slides page comes with #1262).
- 94991a1: Views of a video (#1260, #1261). `aula site` and `aula web` write an article for each video: `<video>/article/`, with all its text on one page: a heading for each chapter, then its paragraphs. It shows no sources and no other notes for the author. The player and the article have a view switch (Video, Article) under the title. Under the title, the playlist box shows the series and the place of the video, and opens the list of videos. The tabs are Chapters and Transcript. The title card has the chapter row "0.". The theme field `page.article` (default `true`) turns the article off.
- dfcd7b7: The Node and CLI packages keep one copy of each shared helper, in the lowest package all its users import, and the copies that disagreed now act the same (#1269):

  - `@beff/aula` exports `tagText`, and `@beff/aula-method`'s `paragraph` uses it: a bad escape or a line break in its text is the core tag error at its line, not a plain error with no mechanism message.
  - `aula check` prints the total time of a series with `formatDuration`: 119.6 seconds is `2 min 0 s`, never `1m 60s` (`0.0s` is now `0.0 s`).
  - A missing ffmpeg is the same `AulaError` (`ffmpeg is not on the PATH`, hint `install ffmpeg`) from `aula export` and from a render task's ffmpeg: one spawn helper in the CLI, with an optional stdin feeder.
  - `aula site` and `aula web` read a package in `node_modules` where the host really loaded it (the nested copy `aula export` uses), and a file named `..x` inside a folder is inside it.

- 6b987f9: Text export for agents (#1263): `aula site` writes `<video>/index.md` for each video whose theme leaves `page.article` on — its title, chapter headings and paragraph text as Markdown — and `llms.txt` at the site root listing them; `aula web` serves the same files. Each page of such a video links the file with `<link rel="alternate" type="text/markdown">`, and the title block's Markdown button (next to the Video/Article switch) opens it in the browser as text. A video with `page.article: false` has none of these.
- 9d31c5f: The Markdown link (#1263) is now a segment of the view switch: Video, Article and the small `MD` segment sit in one `nav`, and `MD` opens `<video>/index.md` as text. It shows only when the video has its article, and it is not a view (no `aria-current`).

## 0.23.0

### Minor Changes

- c35a452: The captions of the player sit higher by default: 8 % of the picture height above its bottom edge, not at the edge (#1159). They still move above the bar while the controls show. Two new rows of the settings menu, after Captions: Caption position (Bottom or Top) and Caption colours (White on dark or Yellow on dark). Each row shows "Auto · <value>" for the video's value, and has "Use the video's value"; the browser keeps a pick (`aula.captions.position`, `aula.captions.colors`). The theme has two new fields for their defaults: `captions.position` (`"bottom"`, the default, or `"top"`) and `captions.colors` (`"white-on-dark"`, the default, or `"yellow-on-dark"`). The exported MP4 does not change.
- 210b7c6: The page of the player takes its colours from the theme of the video (#1157). The accent of the page (the selected tab, the chosen row, the times of the transcript, the focus ring) is `theme.page.accent` in the mode of the page, and the player box (the bars around the picture) is `theme.picture.background`. The soft accent of the chosen row is now 12 % of the accent on the page. Breaking: each colour of `theme.page` must be `"#RRGGBB"`, with a contrast of 4.5:1 or more on the page of its mode and on its chosen row; else the call that gives it is an error with the new code `accent-contrast`.

### Patch Changes

- f850c76: `m.Create`, `m.Uncreate` and `getSubcurve`: when a part ends at the start of a curve, the part keeps that curve as a curve of no length, as Manim CE's `pointwise_become_partial`. A square half drawn has 12 points, not 8.
- 0925683: `m.DashedLine(a, b).addTip()` puts a tip on the end of the line, as in Manim CE (#1241). `positionTip` and `resetEndpointsBasedOnTip` use `getStart`, `getEnd` and the handles, and `putStartAndEndOn` moves the whole family by `getStart` and `getEnd`, as Manim does. So a second tip on an `Arrow` or a `DoubleArrow` and `putStartAndEndOn` on a `DashedLine` also match Manim now.

  Also as in Manim CE: `getStart`, `getEnd` and `pointFromProportion` on a Mobject with no points of its own (a group) are an error (`mobject-no-points`), not the origin; `m.NumberLine` is a `Line`, with `getFirstHandle`, `getLastHandle` and `addTip`; and `arc.getAngle()` is the angle that the arc turns by.

## 0.22.0

## 0.21.0

### Minor Changes

- a034342: A file is an import, as in Vite (#1127). A video or a kit imports each picture, clip and font file
  (`import logo from "./brand/logo.svg"`) and gives the default export, an `Asset`, to `m.Image`,
  `embed` (the file and `image`) and `theme.picture.fonts` (`{ family, file }`). `asset("…")` and
  string paths are gone: a string is an error with the fix (`asset-path`), and a font entry has
  `file`, not `path`. `@beff/aula` declares the modules of `mp4`, `webm`, `wav`, `mp3`, `png`,
  `jpg`, `jpeg`, `webp`, `gif`, `svg`, `ttf` and `otf` for TypeScript. The new entry
  `@beff/aula/vite` exports `aulaFiles()`, the Vite plugin for the Vitest of a kit
  (`plugins: [aulaFiles()]` next to `setupFiles: ["@beff/aula/vitest"]`), so an imported file is
  an `Asset` in kit tests too. Every loader of aula (the CLI in Node, the bundle of `aula web` and
  `aula site`, and `aulaFiles()` in Vitest) loads an
  import of a file with one rule, and stops at the line of an import whose file is not there
  (`import-missing`) or that is neither a module nor a file that aula loads (`import-kind`), with
  the fix. `aula site` carries exactly the imported files. The owner-repository rule and `asset-outside`
  are gone.
- 8260945: The first line of each finding shows its code after the severity, as rustc does: `warning[narration-waits]: the narration waits 2.1 s for this move`. It is the same in `aula check`, `aula timeline` and `aula preview`, and the argument errors of the CLI read `error[wrong-argument]: missing <out>`. `reference/cli.md` of `@beff/aula-method` lists each code with what it means and how to fix it. Every error that aula makes in TypeScript now has its own code (`not-index`, `no-chapter`, `lexicon-shape`), not the generic `error`. To upgrade, change a script or test that matches `error: ` or `warning: ` at the start of a finding to match `error[` or `warning[`, or better, read `code` from `--json`.
- 550b7f5: Breaking: five small differences from Manim CE are gone (#1169).

  - `mob[i]`, `mob.length` and `for (const x of mob)` use `mob.split()`, as Manim's `__getitem__`, `__len__` and `__iter__`: a mobject with points of its own is item 0 of itself. `arrow[0]` is now the arrow and `arrow[1]` its tip; a group without points of its own is unchanged. Use `mob.submobjects[i]` for a submobject.
  - `m.Rectangle(color, opts)`: the colour is the first positional argument, as in Manim. `m.Rectangle({ color })` still works.
  - `m.Unwrite(mob, { reverse: false })` leaves the mobject on the scene with no points, as in Manim. `reverse: true` (the default) still removes it.
  - `m.DrawBorderThenFill(mob)` draws each outline 2 wide when no `strokeWidth` is given, as in Manim, not in the stroke width of the part.
  - `vector.coordinateLabel()` gives a `Matrix` (`MatrixMobject`), as in Manim, not a `MathTex`.

- 7a9fa11: Breaking: more aula-only names leave the API of `m`, and the `…ByTex` methods match parts as Manim CE does (#1153, #1155).

  - `m.lerp(a, b, t)`: use `m.interpolate(a, b, t)`, which gives the same point.
  - `mob.id()`: compare two mobjects with `a === b`.
  - `mob.contains(x)`: `mob.submobjects.includes(x)` for a child, or `mob.getFamily().includes(x)`.
  - `mob.hasUpdaters()`: `mob.getFamilyUpdaters().length > 0`.
  - `formula.getPartsByTex(tex)`: filter `formula.submobjects` with `formula.texStrings`.
  - `formula.indexOfPartByTex(tex)`: `formula.indexOfPart(part)` with the part of `formula.getPartByTex(tex)`.
  - `NumberLine.createLabelTex`, `BarChart.createBar`, `BarChart.addBars`, `Graph.init` and `VectorField.setUp` (also on `ArrowVectorField` and `StreamLines`) were Manim's private steps: they are no longer methods.
  - `getPartByTex`, `setColorByTex`, `setOpacityByTex` and `setColorByTexToColorMap` match a part when its LaTeX is the text, as in Manim CE: `setColorByTex("c", …)` no longer colours the part `"c^2"`. The `substring` and `caseSensitive` options are gone (Manim ignores them).
  - The hint of the shape limit (`limit-shapes`) names `m.VMobject().setPointsAsCorners(points)` instead of the removed `Polyline`.

- b336d1f: Breaking: `MathTex` and `Tex` have one part for each tex string, as in Manim CE (#1161). An isolated substring (`substringsToIsolate`, the keys of `texToColorMap`) is no longer a part of its own: its glyphs stay in their part, and a group outside the tree holds the same glyphs (Manim's `id_to_vgroup_dict`), so `m.MathTex("x + y = z", { substringsToIsolate: ["x", "z"] })` has 1 part, not 3, and its `[0][0]` is the glyph `x`. `getPartByTex`, `setColorByTex`, `setOpacityByTex` and `texToColorMap` find the parts and the isolated substrings, as Manim does. Code that indexed an isolated substring as a part (`formula.submobjects[2]`) uses `formula.getPartByTex("z")`.
- 61ba4f7: Breaking: a reading has `say` and `phonemes` at the same level (#1132). `say` is text that every provider of voices reads; `phonemes` has the phonemes of each provider that reads phonemes, keyed by the provider (only `aula`). A provider says its phonemes, else the `say`, else the word as written. The provider tables of #1071 are gone:

  - `pronounce("GB", { aula: { say: "gigabytes" }, phonon: { say: "gigabytes" } })` is now `pronounce("GB", { say: "gigabytes" })`.
  - `pronounce("Mobject", { aula: { phonemes: "ˈɛm ˈɒbʤɪkt" }, phonon: { say: "M object" } })` is now `pronounce("Mobject", { say: "M object", phonemes: { aula: "ˈɛm ˈɒbʤɪkt" } })`.
  - `lexicon: { aula: { GB: { say: "Great Britain" } }, phonon: { GB: { say: "Great Britain" } } }` is now `lexicon: { GB: { say: "Great Britain" } }`, and a kit's lexicon is spread as `lexicon: { ...lexicon, … }`.

  `aula check` gives an error for a reading with no `say` and no phonemes, a key of a reading that is not `say` or `phonemes` (the old tables too), and phonemes for a provider that reads text (`phonon`). The types `Readings` and `TextReading` are gone; `Reading` is the new form, and `ProviderPhonemes` is the type of its `phonemes`. The skill's rule "Said right" shows the new form.

- 5adce21: Breaking: the style of a video is one field, `theme` (#1157). A theme has four groups: `picture` (the colours, sizes and fonts of today's theme, and the font files `fonts` and the `card`), `narration` (`narrator`, `paragraphPauseSeconds`, `sentencePauseSeconds` and the `lexicon`), `captions` (`on`, `size`) and `page` (`accent`). `m.theme` is the complete default theme. `AulaVideo` and `AulaSeries` take a part of a theme (`m.ThemePart`): the parts are laid over `m.theme`, from the repository series down to the video, and for each field the nearest part wins; the font files and the words of the lexicon add up. `m.mergeTheme(...parts)` lays parts over each other in code, for a kit with a video.

  `aula check` (and each define call) reports a group, a field or a value that a theme does not have, at its line.

  To upgrade:

  - `AulaVideo({ theme, card, fonts, lexicon, recommendedNarrator, pauseBetweenParagraphsSeconds, pauseBetweenSentencesSeconds })` becomes `AulaVideo({ theme: { picture: { ...theme, card, fonts }, narration: { lexicon, narrator, paragraphPauseSeconds, sentencePauseSeconds } } })`; the same in `AulaSeries`.
  - A kit exports one part of a theme: `export const theme: m.ThemePart = { picture: { … }, narration: { lexicon } }`. A video that adds to it: `theme: m.mergeTheme(kit.theme, { narration: { narrator: "phonon/maeve" } })`.
  - `Heading.theme` is the complete theme of the video: read `heading.theme.picture.accent`, not `heading.theme.accent`.

- b9ecf86: Breaking: the API of `m`, the mobjects and the scene `s` has only Manim CE's names (#1133). These aula names are gone; use the Manim way:

  - `mob.becomePointsOf(other)`: `mob.become(other)` with an object of the same shape.
  - `s.canvas()`: `s.getTopLevelMobjects()`, or `m.VGroup(...s.getTopLevelMobjects())` for one group.
  - `mob.fitWidth(w)`: `if (mob.width > w) mob.scaleToFitWidth(w)`.
  - the `numDashes` option of `m.DashedLine`: `dashLength`, or `m.DashedVMobject(m.Line(a, b), { numDashes })` for an exact count.
  - `m.Polyline(...points)`: `m.VMobject().setPointsAsCorners(points)`.
  - `m.settle(anim)`: `anim.begin(); anim.finish();`.

  `m.VMobject()` is now named `VMobject` in errors (it was `VGroup`). The few names that are not in Manim on purpose are in the table "Names that are not in Manim" of the API docs, and a test fails on a new one.

- c6fe957: The page of the player shows in a light or a dark mode (#1214). A new Appearance setting picks Auto (the browser's `prefers-color-scheme`), Light or Dark, and the browser keeps it (`aula.mode`). The theme has a new field `mode` (`"viewer"`, the default, or a forced `"light"` or `"dark"`: it wins over the viewer's choice and hides the row), and each colour of `theme.page` is now `{ light, dark }`; `m.mergeTheme` merges each mode on its own. A plain page colour is valid only in a part that forces a mode. The loading splash shows in the same mode. The picture does not change with the mode.
- 36d8265: Breaking: `@beff/aula` no longer exports `phonemize`. Test a reading with the CLI: `aula tokens <folder>` reads JSON lines `{"text"}` on stdin and prints the phonemes that the narrator reads, with the lexicon of the video of the folder (#1131). The skill and the docs name only this way.
- 1e66fea: Breaking: the `title` of `AulaVideo` and the `heading` of `AulaChapter` take only `` say`…`  `` (#1128). Each text that the narrator speaks is a `say`; a plain string is only for text that is never spoken (ids, the `title` of `AulaSeries`, the `metaphor`). A plain string there is a type error, and at run time an error at the line of the call with the fix: `` AulaChapter: write heading: say`…`, not a string ``.

  - `heading: "Double the side"` is now `` heading: say`Double the side`  ``.
  - `title: "Inside the Rust Engine"` is now `` title: say`Inside the Rust Engine`  ``; import `say` in the video module.

  `narrationScript` takes the `titleParts` of the title, not its `title` string. ADR 07 has the decision and the rule for a new field of the API: a field that the narrator speaks is a `SayRow`, any other text is a string. The skill's rule "Said right" shows only the `say` form.

- 498e050: `theme.picture.ink`: the colour of a text and a shape that gives none, white by default (#1212). `m.Text`, `m.MathTex`, `m.Tex`, `m.DecimalNumber`, `m.Line`, `m.Square`, `m.Arrow`, `m.Brace`, `m.Dot`, number lines and the other mobjects that are white in Manim when no colour is given take the ink of the video's theme; a colour given on the call wins. A light `background` with a dark `ink` needs no colour on each call. The theme check refuses an `ink` that is not `"#RRGGBB"`. The example `examples/light-theme` shows a light theme.

### Patch Changes

- dfa6a06: `aula check`, `aula timeline` and `aula preview` send the cues to the narrator while the order pass runs its checks, not after it: the order pass lets the worker pool run between chapters, so the pool starts its workers and gives them the cues during it. The narrator reads and hashes aula-voice's weight file once for each command, in one read. An error of the order pass is the result, with the same output as before; the cue work in progress then ends with the command.
- 3cacc89: The scene keeps a position and a stroke width to 0.001 px, as the outlines, not to 0.01 px. A pruned key was within 0.01 px of the rounded numbers, so with the rounding a point could be 0.015 px from its place: an object whose speed changes (a stream whose `rate` tracker a move animates) drew frames that differ from the recording that keeps every look (#1148).
- 3c7e7ba: `TransformMatchingTex` and `TransformMatchingShapes` match the parts as Manim CE does (#1168). All the source parts with one key make one group, which morphs into the group of the target parts with that key, so two `x` parts can become three. The source parts with no match move to the centre of the target parts with no match (to the origin when there are none) while they fade out, as Manim's `FadeOut(..., target_position=...)`; the target parts with no match fade in where they are.
- f4e6f2d: `TransformMatchingTex` and `TransformMatchingShapes` follow Manim CE in three more places (#1208). The parts that `keyMap` pairs `FadeTransformPieces` into each other instead of morphing. With `fadeTransformMismatches`, the parts with no match `FadeTransformPieces` into each other, piece by piece, instead of stretching as one group. At the end, the parts of the source are as they were before the animation (Manim's `clean_up_from_scene`), and the target takes their place.
- 7412fad: `TransformMatchingTex` and `TransformMatchingShapes` with `transformMismatches: true` follow Manim CE (#1211): no copy of the target's parts with no match fades in during the animation. The source's parts with no match morph into them, and the target shows at the end.

## 0.20.0

### Patch Changes

- f63529a: The web player plays the sound at the rate of the device, with no resample by the browser or the system. Before, the player asked for an audio context at 24 kHz, the rate of the narration. Then the browser or the system resampled the sound to the device rate (48 kHz on most devices), with a short filter that cut near 10 kHz and rang. Now the player opens its audio context at the default rate, and the build mixes each chapter at that rate. The mixer resamples the narration and the music with the filter of `aula export` (swresample, 256 taps, Kaiser window): the web player and the export give the same sound. A sound at another rate than the audio context is an error.

## 0.19.2

### Patch Changes

- a1d3b93: The player no longer throws away speech that it made. Before, when the position moved more than 30 seconds past a chapter, the build dropped the speech of its cues, and a seek back narrated the chapter again. Now the build keeps the speech of each cue that it made until the video or the voice changes. A seek back draws the chapter again from the kept speech at once, and asks the narrator for nothing.

## 0.19.1

### Patch Changes

- 0.19.0 was not published: a check before the publish did not know the new exports `isAulaVideo`, `isAulaSeries` and `isAulaChapter`. This version has the same changes as 0.19.0.

## 0.19.0

### Minor Changes

- 97f6fc4: The three kinds of value have names: `AulaVideo` (one video), `AulaSeries` (a series of videos and of series) and `AulaChapter` (one chapter). Each name is a plain function and the type of the value that it returns. Write `export default AulaVideo({ id, title, music, chapters })`, `export default AulaSeries({ id, title, videos })` and `export default AulaChapter({ id, heading, metaphor, camera, rows })`. There is no `new`.

  Each value is a plain object with a tag: `_tag` is `"AulaVideo"`, `"AulaSeries"` or `"AulaChapter"`. It has no symbol key. aula recognizes a value only by its tag, so the value keeps its kind after a spread or a copy. `@beff/aula` exports `isAulaVideo`, `isAulaSeries` and `isAulaChapter`, which check the tag.

  `AulaVideo` now checks each entry of `chapters`: `AulaVideo: chapters[1] is not an AulaChapter`. The errors name the kind: `AulaSeries: videos[2] is not an AulaVideo or an AulaSeries`, and `the default export of index.ts is not an AulaVideo or an AulaSeries`. A message that started with `defineProject:`, `defineSeries:` or `defineChapter:` now starts with `AulaVideo:`, `AulaSeries:` or `AulaChapter:`.

  The old names are deleted, with no alias. Change each import:

  | Old name            | New name            |
  | ------------------- | ------------------- |
  | `defineProject`     | `AulaVideo`         |
  | `defineSeries`      | `AulaSeries`        |
  | `defineChapter`     | `AulaChapter`       |
  | `ProjectDefinition` | `AulaVideo`         |
  | `SeriesDefinition`  | `AulaSeries`        |
  | `ChapterDefinition` | `AulaChapter`       |
  | `ProjectFields`     | `AulaVideoFields`   |
  | `ProjectFieldsOf`   | `AulaVideoFieldsOf` |
  | `SeriesFields`      | `AulaSeriesFields`  |
  | `ChapterFields`     | `AulaChapterFields` |
  | `ProjectFont`       | `FontFile`          |

  The fields of the three values keep their names. In the docs and in the skill of `@beff/aula-method`, "project" now means only the whole work of a repository; one video is a "video", and the folder that a command gets is "the repository".

- 5dbcb0a: The lexicon and `pronounce` now give one reading for each voice provider: `aula` and `phonon`. Each voice uses the readings of its provider. A voice of `aula` takes `{ say }` or `{ phonemes }`. A voice of `phonon` reads text, so it takes only `{ say }`. A provider with no reading for a word reads the word as written.

  Old:

  ```ts
  defineProject({ lexicon: { Felix: { phonemes: "fˈilɪks" } } });
  say`${pronounce("GB", { say: "gigabytes" })}`;
  ```

  New:

  ```ts
  AulaVideo({
    lexicon: {
      aula: { Felix: { phonemes: "fˈilɪks" } },
      phonon: { Felix: { say: "fee-lix" } },
    },
  });
  say`${pronounce("GB", {
    aula: { say: "gigabytes" },
    phonon: { say: "gigabytes" },
  })}`;
  ```

  A kit exports the same shape: spread `kit.aula` into `aula` and `kit.phonon` into `phonon`. The old flat lexicon is now an error at `AulaVideo`. A `{ phonemes }` reading under `phonon` is an error too.

  `aula check` gives a note for a word that has a reading for another provider, but none for the provider of the voice of the run. The note names the key to add, for example `give phonon: { Felix: { say: "…" } }`.

- aa3d05c: Each voice id is now `<provider>/<voice>`. The provider is the code that runs the voice: `aula` or `phonon`. The built-in voice changes its id from `aula-voice` to `aula/aula`. The ids of the Phonon voices (`phonon/maeve` and the others) do not change. The model keeps its name, aula-voice.

  - `recommendedNarrator: "aula-voice"` → `recommendedNarrator: "aula/aula"`, or remove the field: `aula/aula` is the default.
  - `--voice aula-voice` → `--voice aula/aula`.

  The old id is the error `voice-unknown`, which lists the ids. The player ignores a kept setting with the old id and uses the recommended voice.

### Patch Changes

- 51ecafd: The player's build now slows down or stops only when the next chapter is ready too. Before, the build used 1 worker when 20 seconds after the position were ready, and it stopped at 60 seconds. A chapter plays only when every cue of it has its speech. So in a long chapter, 1 worker could not make all of the next chapter in time, and the player waited at the chapter edge. Now the build uses all of its workers until the next chapter is ready. Then it uses 1 worker, and it stops when 180 seconds after the position are ready (before, 60 seconds), and the next chapter is ready. The next chapter is always in the window of the build.
- 692d12f: The narration no longer cuts quiet sound at the start and at the end of a sentence. Before, aula cut each sentence at its first and last loud sound, so soft starts (such as "h", "f" and "s") and the fade of the last sound were lost. Now each sentence keeps 150 ms of the voice's audio before its first sound and 200 ms after its last sound. The fade-in and the fade-out are in these margins, so no sound of the speech changes. The pauses between sentences and between paragraphs stay the same: a pause is still the time from the last sound to the next first sound. Each cue now starts 150 ms before its first word.

  When the narration waits for a move, or plays an embed clip, before the first word of a sentence, the silence now comes before the quiet start of that sentence. Before, it could come between the quiet start and the word.

- bb631aa: The types of `@beff/aula` now export each name that its JavaScript exports. In 0.18.0, `dist/index.d.ts` did not declare `defineSeries` and `voices`, and did not export `ProjectFont`, `SeriesFields`, `SeriesDefinition`, `Voice`, `Music`, `CameraMode`, `ParagraphOptions` and `ProjectFieldsOf`. `aula check` passed, but `tsc --noEmit` failed on a project that used these names. Remove the workarounds: import these names from `@beff/aula`.
- 772fe5f: A pick of a voice in the player no longer stops playback with no end. Before, after a pick, the player started only when 2 seconds of the speech of the next chapter were ready. When the chapter at the position had 60 seconds or more left, the build did not make the next chapter yet, so the player waited for it forever, with no error. Now a start after a pick uses the rule of every start: it plays when 2 seconds after the position are ready. Also, when the build stops with less than 2 seconds ready after its place while the player waits there, the player shows the error screen.

## 0.18.0

### Minor Changes

- 5d01300: One rule for every file that a project or a kit names (#922): a path starts at the folder of the source file that gives the path. This applies to `m.Image`, to `embed` (the file and `image`) and to `fonts`.

  - `asset("./brand/logo.svg")` is new. It makes a file value at the line of the call, and you can pass it to another file. `m.Image`, `embed` and `fonts` take a string or an asset.
  - A kit ships its own files: a logo, pictures, fonts. `aula bundle`, `aula site` and `aula web` carry the asset files of each package that a project imports, at `node_modules/<name>/<path>`. A project replaces a kit file with its own asset (refer to `examples/kit-logo`).
  - A picture on the title card works (`heading.chapter === 0` in a card). The title card runs with the project file, so each error of a card has a place.
  - Each file error is at the line that gave the path, with `used at` and `title card of` lines and the frames of the kit. The codes are `asset-missing`, `asset-outside`, `asset-path`, `asset-kind`, `asset-file` and `font-file`.

  What breaks:

  | Call                                             | Before                          | Now                              | Breaks when                               |
  | ------------------------------------------------ | ------------------------------- | -------------------------------- | ----------------------------------------- |
  | `m.Image("x")` in a chapter file                 | From the chapter file           | The same                         | Never                                     |
  | `m.Image("x")` in a helper file, a card or a kit | From the chapter file that runs | From the file of the call        | The file of the call is in another folder |
  | `` embed`…`("x") `` and `{ image }`              | From the project folder         | From the chapter file            | The chapter file is in a subfolder        |
  | `fonts: [{ path: "x" }]`                         | From the project folder         | From `index.ts`: the same folder | Never                                     |

  How to find it: run `aula check`. When a path has no file under the new rule but has one under the old rule, the error (`asset-missing`) gives the old file in its hint: `Note: X is a file. Before 0.18 this path started at the chapter file` (or `at the project folder` for an `embed`). To fix it, correct the path from the file of the call, or make the asset in the file next to the picture with `asset("./x")` and pass it.

- d09e696: Every folder has an `index.ts`. A group of videos is `defineSeries` (#1003).

  - Each command reads only `<folder>/index.ts`. With no `index.ts`, it stops: `no index.ts in <folder>: export default defineProject(...) or defineSeries(...)`. There is no folder scan, no order prefix and no section folder.
  - `defineSeries({ id, title, videos, recommendedNarrator?, theme?, card?, fonts?, lexicon? })` lists its videos and nested series in order. A video uses its own value of each optional field, else the value of the nearest series above it, as a whole value.
  - `defineProject`, `defineSeries({ id, title, videos })` and `defineChapter` need an `id`: lowercase letters and digits, in words joined by one `-`. It is the URL of a video, its name in `aula check` and in `--video`, and the chapter name (`double-the-side`, with no number; a chapter id is not `title`). The title is a display string only.
  - `preview`, `export`, `script` and `timeline` take `--video <id>` on a series.
  - `aula site --title` and `--voice` are removed: the title and the voice come from `index.ts`.
  - The web app shows the id of each video under its title.

  To migrate: add an `id` to each `defineProject` (its folder name without the number prefix keeps its URL) and to each `defineChapter`. A chapter name loses its `NN-` number: `01-double-the-side` is now `double-the-side`. Add an `index.ts` with `defineSeries({ id, title, videos })` that imports and lists the videos of a folder.

- 9d966a3: The pauses of the narration are the set values, for every voice (#1009). A pause is the time from the last sound of one speech to the first sound of the next. Each voice cuts the silence before its first sound and after its last sound, and aula puts all the silence.

  - `defineProject` and `defineSeries` have two new optional fields. `pauseBetweenParagraphsSeconds` (default 2.0) is the pause between two paragraphs. `pauseBetweenSentencesSeconds` (default 1.0) is the pause between two sentences of a paragraph. A video uses its own value, then the value of the nearest series, then the default. A value below 0, or a value that is not a finite number, is the error `pause-invalid` at the define call.
  - The fixed pauses are 0.5 s longer: 1.7 s after the title, 1.5 s after a heading, and at least 2.0 s at the end of a chapter. The card still docks inside them.
  - All voices use one path: a voice makes the audio of each sentence, and aula cuts each sentence to its sound (the first to the last 10 ms frame above -40 dBFS) and puts the set pause between them. The clock of a cue (`time`) is its speech without the samples, for each voice. So `aula check`, `aula preview` and `aula timeline` now make the speech of each cue too, and take longer.
  - A video is longer than before: about 1 s more for each paragraph, and about 0.5 s more for each sentence.

- 0602fdc: The 25 English voices of Phonon 31M (`phonon/<name>`, for example `phonon/maeve`) narrate next to aula-voice (#934).

  - `defineProject({ recommendedNarrator: "phonon/maeve" })` gives the voice of a run that gives none. `--voice` of `check`, `preview`, `script`, `timeline` and `export`, and the voice setting of the player ("Use recommended", "Force <voice>"), choose the voice of the run.
  - The player runs Phonon on a cross-origin isolated page, and loads it when it is needed, with a loading indicator and "Cancel". The first cue of a Phonon voice runs on Phonon's thread build. The build tag names the voice that plays.
  - A sentence of a `say` has at most 22 words: a longer one is the error `sentence-too-long` of `aula check`.
  - Phonon gives no word times: aula-voice gives them, through a time warp of the two sounds.

- 1d6912f: Pictures are textures (#896). The player and the export draw every picture (PNG, JPEG, WebP, GIF and SVG) through one texture mechanism, in Rust, which both use:

  - Before playback, aula finds the largest size of each picture on screen in the chapter, from the recorded scene. It makes one texture at that size, and a mip chain from it (1/2, 1/4 and smaller), in linear light with premultiplied alpha.
  - Each frame draws the picture from the two levels nearest to its size on screen and blends them (trilinear filtering). A move, a turn, a fade, a zoom or a scale makes no new pixels.
  - A picture is never shown larger than its texture. Only a raster file shown larger than its own pixels is stretched.
  - A texture side is at most 8192 pixels. `aula check` says when a picture needs more (`picture-too-large`).

  So a zoomed SVG is sharp in the player, a large photo shown small uses less memory, and the player and the export give the same picture.

### Patch Changes

- 2a39ed3: A narration text that is too long for the narrator is now an error at its place, not a crash of the engine (#944). The limit is 4 096 tokens (words and marks) in one paragraph, heading or title. `aula check`, `aula export`, `aula timeline` and the web player give the error `limit-narration-text` at the line of the paragraph, with its longest `say`, a quote of its start, its length, the limit and the fix: split the paragraph into shorter ones. Many short texts in one call (more than 512 words of one paragraph, read one at a time) no longer crash the engine.
- 6d162e5: The engine loads in about 0.03 s, not 5 s, in Node, Firefox and Safari (no JSPI): jco's glue no longer throws once for each export while it loads.

  The worker pool of the CLI (#938) uses worker threads, and grows by need:

  - It starts one worker on the first task, and a new one only when more than 4 tasks wait for each ready worker. A small project runs on one worker: `aula timeline` of a small project takes about 1.2 s, not 11.5 s.
  - Its size is one worker for each physical core, and not more workers than the free memory holds.
  - A command that narrates starts one worker at once and loads its narrator.
  - The threads share the compiled engine: a second worker adds about 80 MB, not 320 MB.

- d82ffae: The worker pool and the run of a chapter close with `await using` and `using`. When an error stops a command, the command also stops its workers (#941).
- f76a441: The scene stores each animation one time, and the sampler computes each frame from it (#901, step 3). A move, a scale, a fade, a change of colour and a morph of one outline into another are stored as segments with their clocks, not as a key for each frame. A built-in rate function is stored by its name; a rate function of a chapter is stored as a table of its values. Long morphs of many lines and grids of many dots now render in a few seconds and in less memory.
- e18c388: The scene stores `Create`, `Uncreate`, `Write`, `Unwrite`, `DrawBorderThenFill`, `ShowPassingFlash`, `Circumscribe`, `Flash` and `MoveAlongPath` one time, and the sampler computes each frame from them (#901, step 4). A long `Create` of a large curve, and a `Write` or a morph of a long text, now render in a few seconds and in less memory. A text that morphs into a text whose letters have fewer contours is stored as a morph, not as a look for each frame.

  An `alwaysRedraw` keeps its objects from frame to frame, and frees the objects that its function made after each frame (#901, step 5). A long `alwaysRedraw` of a large curve now ends with the error of the recording limit in a few seconds, and does not fill the memory. An object that the function of `alwaysRedraw` made is for one frame only: a later use of it is an error. `become` with an object of the same shape keeps the members of the object, as in Manim.

  A scene with many objects that stay on screen for a long chapter is much smaller: the index of the layers of each frame no longer grows with the length of each layer. A scene file of an older version does not load: render the chapter again.

- f9c8ac0: The engine frees the memory of a chapter when the chapter ends. `renderChapter`, `readChapter` and `checkChapter` drop the chapter and free the objects that it made, also after an error. So `aula export` and `aula web` render many chapters in one process in the memory of one chapter. A chapter that uses an object of an earlier chapter gets a clear error: make the objects of a chapter in its rows function. In a chapter, the recording writes the layer of an object when the object leaves the stage, and frees its frames (#901).

  A frame now costs the objects that change on it, not all the objects on the stage. A chapter with many plays of one object among many renders in linear time: 1 000 words that each change colour take 2 s, not more than 180 s. `aula check` compares a text again only when it or the text or shape next to it changed.

## 0.17.0

### Minor Changes

- eab0799: The engine has five hard limits. A scene over one of them gets a clear error at the call, with the fix, and not a wasm trap: groups nested more than 500 levels deep, animations nested more than 100 levels deep, an object with more than 100 000 curves, a move that shows more than 20 000 shapes at one time, and a chapter whose recording is more than 1 GiB. Refer to the limits in `reference/api.md`.
- 44799d8: `@beff/aula` exports `phonemize` (#894). `await phonemize(text, lexicon)` gives the phonemes that the narrator reads for a text, with an optional project lexicon. It loads the engine and the G2P data on its first call, so it needs no setup, in Node and in a Vitest test. Use it to test a reading before the narration: `await phonemize("aula", { aula: { say: "ow la" } })`. `@beff/aula/text` stays private. In `@beff/aula-method`, rule 12 of RULES.md names this import in place of `@beff/aula/text`, which the published package does not export.
- 3306e5b: `m.Image("logo.svg")` draws an SVG file as one picture, with its fills, strokes and linear gradients. It moves, scales, rotates and fades as one object, like a PNG. `aula check` parses the file with resvg, the renderer of the export, and stops at the line of the call when the file does not parse or draws nothing. The web player draws an SVG at its own size times the device pixel ratio, so it is as sharp as a PNG of that size.
- d81fb5b: A project can give its own font files, and a text can choose its font (#886, #874).

  - `defineProject({ fonts: [{ family, path, weight, style }] })` gives one TTF or OTF file of the project folder for each face of a family. A WOFF or WOFF2 file is an error (`font-file`).
  - `m.Text` and `m.MarkupText` take `font`, a family name as Manim's `font`: a family of the project, `"Nunito Sans"` (the house font) or the built-in `"Monospace"` (JetBrains Mono). Every glyph of `"Monospace"` has the same advance.
  - `weight` and `t2w` take a number from 1 to 1000 as well as a Pango name. A project font needs a file of the exact weight. A family or a weight that has no file is an error at the call (`unknown-font`, `missing-font-weight`).
  - The theme sets the default font of each role: `bodyFont` (every text with no `font`), `headingFont` (the cards and the docked heading) and `monoFont` (`m.Code` and `"Monospace"`). `m.Text` takes `role` (`"body"`, `"heading"` or `"mono"`). One resolver gives the face of every text: its `font`, else the theme font of its role, else the built-in face of the role.
  - `m.Code` takes the mono role's font.
  - `aula check` reports a font file that is missing or not a font, two files for one face, and a theme font with no file, at the `defineProject` call. It measures each text in its own font, and its missing-glyph warning uses the faces of that text.
  - The web player, `aula site` and `aula export` read the same font files, so they draw the same glyphs.

- 9b76f92: Fonts: the fixes of the review of #889. The project fonts now reach every text, by construction.

  Behaviour changes: aula does not read WOFF or WOFF2 files (convert them to TTF or OTF); an italic text in a project family with no italic face is an error (use `m.OBLIQUE` for a slanted copy); a project face has no fallback face; the text parts of `m.Tex` and `m.MathTex` use the house font (or the project's body font), not MathJax's TeX font.

  - `defineProject({ fonts: [{ family, path, weight, style }] })` gives one TTF or OTF file of the project folder for each face of a family. A variable file gives each weight of its `wght` axis, and its `ital` or `slnt` axis gives the italic faces. A WOFF, WOFF2 or TTC file is an error that tells you to convert it.
  - `m.Text` and `m.MarkupText` take `font`, a family name as Manim's `font`: a family of the project, `"Nunito Sans"` (the house font), `"JetBrains Mono"`, or `"Monospace"` (the family of the mono role). `m.DecimalNumber`, `m.Integer`, the numbers of a number line and `m.Code` take `font`, `role`, `weight` and `slant` too.
  - `weight` and `t2w` take a number from 1 to 1000 as well as a Pango name. A project font needs a face of the exact weight, and an italic text an italic face; `slant: m.OBLIQUE` asks for a slanted copy of the upright face. A family, a weight or an italic that has no face is an error at the call (`unknown-font`, `missing-font-weight`, `missing-font-italic`).
  - The theme sets the font and the weight of each role: `bodyFont` and `bodyWeight` (every text with no other role), `headingFont` and `headingWeight` (the cards and the docked heading, weight 700 by default) and `monoFont` and `monoWeight` (`m.Code` and `"Monospace"`). `m.Text` takes `role` (`"body"`, `"heading"` or `"mono"`). One resolver gives the face of every text: its `font`, else the theme font of its role, else the built-in face of the role.
  - The text parts of `m.Tex` and `m.MathTex` (`\text`, `\textbf`, `\textit`, `\texttt`, and so `m.Title`, `m.BulletedList`, the names of `m.BarChart` and the text labels) are drawn by the engine in the font of their role, not in MathJax's TeX font. With no project fonts, they now use the house font.
  - A text keeps the fonts that were set when it was made: a chapter of a project with fonts refuses a text made outside the chapter (`text-outside-chapter`).
  - `aula check` reports a font file that is missing, too large or not a font, two files for one face, and a role whose font has no face of its weight, at the `defineProject` call. It measures each text in its own font. A project font has no fallback face: its missing glyphs are warnings.
  - The web player, `aula site` and `aula export` read the same font files, so they draw the same glyphs. `aula site` finds the font files by their first bytes, as the engine reads them.

### Patch Changes

- 98d86ce: The web player: after an audio interruption (a page in the background, a call), playback continues when the audio clock runs again, also when the browser does not send the change of state.
- 86eb75e: A transform of many objects into a path of many points no longer stops `aula preview` with a wasm trap (#861). The scene stores a straight morph as its two end outlines and one number for each frame, and the sampler of the web player and the export makes the outline of each frame. A move of 301 lines into a polyline of 600 points over 6 seconds needed 9.4 GB in the recorder and a scene of 1.1 GB; it now needs about 110 MB and a scene of 11 MB, and a longer move needs about the same. The pictures do not change. The scene format is version 2: the engine and the player of one release agree.

## 0.16.0

### Patch Changes

- 51b4815: The narrator uses aula-voice 0.2.12. Its head makes breath and /s/ from a noise in time: sample n of the noise is a hash of n (aula-voice issue #146). Before, it used a fixed table of phases that repeated every 256 frames, and the output of that table was quieter than the model asked for. The first narration downloads the new model (approximately 34 MB). The audio changes; the word times can change too.
- a9c9fbd: The narrator uses aula-voice 0.2.13. It is the same model as 0.2.12 (arm 38), trained to step 100,000 in place of step 50,000. Only the weights change: the settings and the engine stay the same. The first narration downloads the new model (approximately 34 MB). The audio changes; the word times can change too.
- 9851d4a: The narrator engine makes only the aperiodic noise in time of aula-voice v0.2.12. It no longer has the fixed noise table of the releases before v0.2.12, so the audio of those models would be wrong. The engine ignores the key `aperiodic_noise` of the model's `config.json`: v0.2.12 has it, and later exports of aula-voice do not. The audio of v0.2.12 does not change.

## 0.15.4

## 0.15.3

### Patch Changes

- dae2e0e: The narrator uses aula-voice 0.2.10. It is the same model as 0.2.9, trained on for more steps (100,000 in place of 20,000) of its last fine-tune on Kokoro audio made at its own pitch. The settings are the same, so the engine does not change. The first narration downloads the new model (approximately 21 MB). The word times and the audio change a little.
- 3e0ddb2: The narrator uses aula-voice 0.2.11. It is 0.2.10 trained on for 100,000 more steps with a soft edge on its harmonic source: the harmonics above 2.5 kHz do not stop at once, but fall to zero at 5 kHz. The engine makes the same soft edge, and it checks the new setting `source_fade` of the model's `config.json`. The first narration downloads the new model (approximately 34 MB). The word times and the audio change.
- b571496: The build of the web app keeps the state of its loop in one place: one state (loading, working, settling, idle, failed, halted) and one function that changes it. A seek while the build waits for a speech now starts the build again in the new place. Before, a seek at that moment was lost: the chapter at the new place was not drawn, and the loading indicator stayed until the next seek.
- 0444256: `aula check` and `aula preview` give two new warnings on the density of the narration (#798). A paragraph of more than 45 spoken words (about 13 seconds) is a warning at the paragraph (`long-paragraph`): split it into paragraphs of 2 to 4 sentences. A chapter that speaks more than 185 words a minute, over its length with its pauses, is a warning at the chapter (`fast-chapter`): cut words, not pauses. The method's SKILL.md says how to fix each. No change to a project is necessary, but a project with long paragraphs gets new warnings.
- da1bcce: `aula check`: the `held-picture-speech` warning now uses the narrator's word times. Before, it counted the written words at 2.5 words a second. Now it comes with the timing warnings (narration waits, slow moves, long paragraphs, fast chapters), and an estimate of the narration gives no warning.
- e9c63de: The pause after a paragraph is now 1.0 s (it was 0.25 s), so you hear a paragraph break. The pause between chapters is now 1.5 s (it was 1.0 s), and so is the pause after the title. Videos are about 6% longer.
- 8ea2f05: The timeline of the web app has the real length of each chapter. Before, a chapter that was not drawn had a length from its text (16.7 characters a second). Now, after the cue at the position, the build times each other chapter on the narrator's clock (the duration predictor alone, with no audio) and runs the engine's pass with no frames for the waits of its moves. It keeps only the length. It draws no picture and makes no audio for these chapters. The estimate is used only before the narrator loads.

  The download bar of the narrator's weight file uses the length of the pinned file. Before, it had no total when the server sent no length or a compressed body.

  The method gives the length target of a video in minutes on the narrator's clock (the length that `aula script` prints), not as a count of words.

- 94787f9: The audio of a video is 2 dB lower: the narration and the music go down by the same amount, so the balance does not change. The narrator speaks at about -20 LUFS, and its loud vowels have peaks up to +0.4 dBTP. Now the true peak of a video is -1 dBTP or lower, and its loudness is about -22 LUFS. The export and the web app keep the same samples. The API does not change.
- c688b3d: The engine mixes all the audio of a chapter: the speech and the music, with every fade and duck. `aula export` and the web app use the same mixer, so they give the same samples. The web app plays one audio for each chapter, and loads the stems of the music before the first play: the loading indicator says "Loading music…" while they load.
- f62079c: The music bed leaves more room for the voice, and its volume changes more slowly. Each instrument goes down by its own duck under speech (pulse 14 dB, piano 12 dB, pad 11 dB, bass 6 dB), the pulse and the piano are lower, and the bed always has a dip of 3 dB at 400 Hz. A heading joins the paragraph after it, so the music does not swell after each heading. The music stays down 0.5 seconds after the speech and then goes up over 5 seconds on a smooth curve. Pauses shorter than 4 seconds keep the music down. Chapters crossfade over 2 seconds, and the video fades out over 5 seconds after the last word. The API does not change.
- 56e507a: The narrator checks the model's settings when it loads the model. The engine has the settings of the aula-voice model as constants (for example the harmonic limit and the window size). Each one must be in the model's `config.json` with the same value. If a value is different or missing, the load fails, and the error gives the key, the value in `config.json` and the value in the engine. The engine's weight file now keeps these settings, so its name changes and aula makes it again on first use.
- aa9b40b: The narrator uses the float32 weights of aula-voice 0.2.10 (`model.safetensors`) in place of the f16 file. The audio of the f16 file was far from that of the float32 model, so the narration now sounds as the model sounds on aula-voice's listening page. The first narration downloads the new model (approximately 34 MB in place of 21 MB). The word times and the audio change.
- 39173e5: The `long-paragraph` and `fast-chapter` warnings of `aula check` and `aula preview` count the words that the narrator speaks, not the written words. A number is its words: "In 2024 we had 1,024 users." is 11 spoken words, not 6. The narrator gives this count with its word times (`Timing.spoken`, `Speech.spoken`), and the narration of a chapter keeps it on each cue (`spoken`). An estimate of the narration has no count, so it gives no density warning.
- 9983477: `aula timeline` prints a pace report for each chapter and for the video (#811): the words a minute over the full length, the longest paragraph (spoken words, seconds and its line), the share of silence, the longest silence, the longest still picture, the mean time between two moves, and the narration waits. The engine computes these numbers on the narrator's clock, from the same spoken words and word times as the density warnings of `aula check`. `aula timeline --json` prints the same numbers as one JSON object. `aula check` does not print the report.
- d2b25be: The player of the web app keeps its state in one place: one state (paused, loading, waiting, held, failed, playing, ended) and one function that changes it. The page shows only what this state gives, so the loading indicator, the play button and the time cannot disagree. Playback, pause, seek and a chapter click work as before.
- 4502ead: The web player writes its page only when something that shows changes (#837). Before, on each animation frame it wrote the seek bar, its background, the time and the caption again, also when they did not change. Firefox then did the layout and the paint of the page again on each frame, and used about 60% of one CPU core while a video played. Now the time and the caption change only when their text changes, and the seek bar moves with a transform, which needs no layout. The seek bar looks the same. Its value for a screen reader changes once a second while the video plays, and at once on a seek or a pause.

  The loading splash also stops its spinner when it fades out. Before, a row that still loaded (for example the voice, when the first video was drawn before the narrator was ready) spun under the hidden splash, and Chromium did the style and the layout of the page again on each frame.

- d6c2cdf: aula draws its own scene in place of Lottie. The engine records each chapter as a scene. One sampler turns frame k into draw commands. The web app paints them with Canvas 2D in a render worker, and `aula preview` and `aula export` draw them with vello_cpu. lottie-web and velato are gone.
- 66253c8: The web app keeps the files that show, their list of videos and the chosen video in one place: one state and one function that changes it. Two fixes come from it. When you open a zip of two or more videos again, the chosen video is built from the new files. Before, its build stopped, and a seek to a chapter that was not drawn waited for ever. And in `aula web`, an edit on disk after a zip opened shows the folder's videos again. Before, the page ignored edits until a reload.

## 0.15.2

### Patch Changes

- f37a425: The narrator uses aula-voice 0.2.8. Its harmonic source stops at 2.5 kHz (5 kHz before), to remove a metallic sound near /t/ and /s/, and it has a last fine-tune on Kokoro audio made at its own pitch. The engine's band limit of the source changes to match. The first narration downloads the new model (approximately 21 MB). The word times and the audio change a little.
- 5ac3329: The music bed is about half as loud (6 dB quieter). It also fades in over about 4 seconds at the start of the video, in the export and in the web app.

## 0.15.1

### Patch Changes

- 67cd47e: The narrator uses aula-voice 0.2.8. Its harmonic source stops at 2.5 kHz (5 kHz before), to remove a metallic sound near /t/ and /s/, and it has a last fine-tune on Kokoro audio made at its own pitch. The engine's band limit of the source changes to match. The first narration downloads the new model (approximately 21 MB). The word times and the audio change a little.
- 7a2d39d: Web app: when the music bed starts or joins, its voice rises from silence over 1 second, so it does not begin at full level.
- db8b7b9: Web app: when Safari stops the audio clock while a video plays (tab in the background), the player freezes at the position, asks the browser to start the clock again, and continues when the clock runs, so a return to the tab can keep playing with no click.

## 0.15.0

### Minor Changes

- a183523: **Breaking change:** each chapter must have a camera mode: `defineChapter({ heading, metaphor, camera, rows })`. A chapter with no `camera`, or with a `camera` that is not a mode, is an error of `aula check`, and the message lists the modes. To upgrade, add `camera: "push-in"` (or another mode) to each `defineChapter`.

  Each camera mode is a slow pulse with a fixed period. It moves the content of the chapter; the chrome (the chapter card and the docked heading) does not move. It starts at rest at the start of the chapter, and it depends only on the time since then: the length of the chapter, the moves and the holds do not change it. The modes are `"push-in"` (scale 1.00 → 1.04 → 1.00 in 48 s), `"drift"` (0.25 units to the right, back, to the left and back in 64 s), `"breathe"` (scale 1.00 → 1.02 → 1.00 in 32 s) and `"off"` (no motion: the same frames as before). The motion is a raised cosine (for `drift`, a half cosine from rest to the first side, then a cosine about the rest), so it starts with no speed and never jumps. Each chapter starts at rest again. `preview`, `export` and the web app draw the same camera.

  `aula check` puts the camera at the most of the mode (both sides for `drift`) on the last picture of each chapter. It warns when the camera pushes a text or a shape out of the frame (`layout-camera-frame`) or under the docked heading (`layout-camera-chrome`). The method says how to choose a mode for each chapter (Storyboards 8), and the reviews check the choice.

- a4b2691: A video can have a music bed under the narration. `defineProject` has a new required field, `music`: `music: { seed: "my-video" }` gives aula's music bed, and `music: false` gives no music. A project with no `music` does not compile: add one of the two forms to each project. The seed only picks a bed from aula's library (the release v0.1.0 of aula-ost), so a change of the seed is safe. Within one version of aula, the same seed gives the same bed. The music is lower under the speech, at its full level in the pauses, and fades out at the end. `aula export` mixes it into the audio, and the web app plays it. `aula check` warns when two projects have the same seed or get the same bed. The music was made with Magenta RealTime 2 (Google).
- 8831695: One safe area for every chapter. The safe area is the frame less a margin on each side (0.27 units at the left and the right, 0.15 units at the top and the bottom), and clear of the docked heading by the same margin. The engine computes the margin from the camera modes: no mode, at any frame, moves a point of the safe area out of the frame or onto the docked heading.

  `aula check` warns when a text or a shape of the content is out of the safe area, after any move, for every chapter and every camera mode (`layout-frame`). The camera checks `layout-camera-frame` and `layout-camera-chrome` are gone: the choice of a camera mode never changes the findings. To upgrade, move each object that gets a new `layout-frame` warning a little into the frame.

  `aula preview` draws the edge of the safe area on each still and motion still as a thin blue dashed line. The method has a new rule (Pictures 11: keep the content in the safe area).

### Patch Changes

- 8ca7c7a: The camera modes are about 4 times slower, at the speed of a slow documentary push-in. `"push-in"` goes from scale 1.00 to 1.04 and back in 48 s (was 12 s). `"drift"` goes 0.25 units to each side and back in 64 s (was 16 s). `"breathe"` goes from scale 1.00 to 1.02 and back in 32 s (was 6 s). The amplitudes, the shapes and the safe area do not change, so `aula check` gives the same findings. No change to a project is necessary.
- f6db56f: The web app shows a loading indicator when a click on a chapter must wait: a ring and "Loading…" on the picture, and a small ring on the line of the chapter. It shows only for a wait longer than 150 ms, it is a status line for a screen reader, and its rings do not turn with reduced motion. A click on a chapter while the narrator speaks a cue of another chapter no longer waits for the end of that speech: the new chapter is drawn at once.
- b097107: A chapter starts at once: there is no silence before the title or before a heading (it was 0.8 s and 1.4 s). So a click on a chapter plays its heading at once. The pause between two chapters is now at the end of the chapter, and it is 1.0 s (it was 1.65 s). The pause after the title is 1.2 s (it was 1.7 s), and the pause after a heading is 1.0 s (it was 1.1 s): the chapter card is docked 1.0 s after the heading ends. The narration script cue has no `leadIn` field now.
- 853ca22: The loading indicator of the web app goes away when the chapter starts to play. Before, it could stay on the screen when the chapter list changed (a new drawing changed the timeline) just before the sound started, or when you chose another video while it showed.
- f3c0522: A move can start a little before its words (a J-cut). The core `paragraph` row takes a lead in seconds: `paragraph(notes, check, { lead: 0.1 })`. Each move of the paragraph then starts that much before the first word of its `say`. The default is 0, so a project that does not give a lead does not change. A move never starts before the end of the move before it, before the card is docked or before the chapter start. Only the start moves: the length of the move, the word times, the narration and the subtitles stay the same, and a lead never adds a narration wait.

  The `paragraph` of `@beff/aula-method` gives a lead of 0.1 seconds. Each chapter that uses it gets the lead with no change.

  `aula preview` takes the still of a move at the last frame before the next move starts in the drawing, and `aula timeline` prints each `show` at its start.

- a85dd99: The music bed is quieter, and its volume changes slowly. Under speech it is about 25 LU under the narration (it was about 21), and at its full level about 15 LU under it (it was about 8). A pause shorter than 3 s between two speeches keeps the music down. The music goes down over 1 s before the speech, and up over 2.5 s after it (it was 0.3 s and 0.8 s). The same values apply to every bed.

## 0.14.4

### Patch Changes

- 1a53a6f: The narrator uses aula-voice 0.2.7. It is the same 25 ms head window as 0.2.6, trained for 50,000 more steps. The first narration downloads the new model (approximately 21 MB). The word times change a little.

## 0.14.3

### Patch Changes

- 0e6c2b0: The narrator uses aula-voice 0.2.6. Its sound head uses a window of 600 samples (25 ms), not 1,200. The shorter window removes the click where a stop meets a vowel (for example, "Rust engine" and "about eight"). The model is a little smaller (about 8.5 million parameters). The first narration downloads the new model (approximately 21 MB). The word times change a little.

## 0.14.2

### Patch Changes

- a235fbe: Web app: a later click starts a new audio unlock when an earlier out-of-gesture `resume()` is still waiting. Same-click play and document unlock still share one wait. Safari still keeps the click's pending `resume()` while interrupted.

## 0.14.1

### Patch Changes

- cea7175: Web app: Safari keeps the click's `AudioContext.resume()` while the context is interrupted. Play does not replace that call after an await, and concurrent unlocks share one wait.

## 0.14.0

### Minor Changes

- 2a8612c: `aula export` always writes `<file>.srt` beside the MP4, and the web player shows the same captions under the picture (on by default, with a captions control next to mute).

### Patch Changes

- 9a8c361: Web app: after a pause and a switch away (a tab or a diff), play starts the sound again on Safari. While the audio is interrupted, the click calls `AudioContext.resume()` so Safari can keep that call for the gesture.

## 0.13.5

### Patch Changes

- f4d318f: Pass diy `runStorage` into the check worker warm `tryTime` call so playlist `aula check` typechecks and runs after the cue G2P reuse change.

## 0.13.4

### Patch Changes

- 6242c83: Use a pool of long-lived check workers for playlist `aula check`, so each worker loads the engine and weights once.
- 6c90ed0: Drop the jco `"use components"` line from the generated engine glue. The line is only for browser telemetry and has no effect at run time. Bundlers no longer print a warning about that line when they build `@beff/aula`.
- 4513640: Stop the dts bundler warning about renamed type names. Turn off `--export-referenced-types` in the `@beff/aula` build. The public names on `m` and the types in the package entry stay the same.
- 8fd75ed: `aula check` adds a diy `runStorage` capability (`InMemoryRunStorage`) with typed maps of pure cue-text → G2P values. The duration model and the notes share one pass. The store stays in memory for the process (no clear, no disk). The check text stays the same.

## 0.13.3

### Patch Changes

- 8489122: Batch independent tagger documents in one matrix product on the shared float crate. Each document keeps its own pad and its own tags. Phoneme strings stay the same.
- c62dd0e: Move the shared float math into one crate. The voice engine calls that crate. The tagger loads its floats through that crate. Tags stay the same. Frame counts stay the same. Audio stays the same.
- 79935dc: The duration model and the tagger allocate no heap memory during one inference. A batch of tagger documents uses that same work space. The work space is sized once at load. A batch that does not fit is an error. A product with fewer than 4 rows computes only the real rows. The tagger maxout and the tag scores use the shared product. Those weights are packed once at load. Tags stay the same. Frame counts stay the same. Audio stays the same.

## 0.13.2

### Patch Changes

- da35e1a: The playback clock does not build cue phonemes. Only `tryTime` builds them for the notes of `aula check`. A seek in the web app no longer waits on that extra G2P work.

## 0.13.1

### Patch Changes

- e3a16f8: The narrator uses aula-voice 0.2.5. It is the model of 0.2.4, trained 40,000 steps more with a better pitch at the start and the end of each voiced sound. In 0.2.4, the pitch dipped for one or two frames before the voice started, and the narrator made a click (for example, at "engine" in "Inside the Rust engine"). In 0.2.5, the click is softer, and words such as "eight" sound much better. The first narration downloads the new model (approximately 21 MB). The word times change a little.
- b3e1660: The narrator clock builds each cue's phonemes once and returns that value. The notes of `aula check` take it. There is no process-wide G2P store.
- 44408c5: The Rust engine owns smooth curves and curve insert.
  `setPointsSmoothly` and the TypeScript curve helpers call the engine.
  The public Manim call `m.bezier` stays in TypeScript.
- f477c2f: The engine gives the time of each say and each embed for `aula script`. The TypeScript copy of the clock is gone.
- 435777c: Make the English part-of-speech tagger in the engine faster. Phonemes stay the same.
- 58af772: Keep one Kokoro symbol list in vocab.ts, and make the engine read that list.
- 3a71152: When many spoken lines change after the pictures exist, run the picture review again.
  A clean `aula check` is not enough after a large rewrite of the words.
- 3a71152: `aula check` warns when a chapter has too few picture changes: more than two spoken lines for each picture, two or more spoken lines with no new picture, or a multi-line still hold that is long in speech.
- 19c41e5: When `aula web` opens a project name that is not in the playlist (a draft that was skipped, a rename, a removal, or an empty playlist), the page shows "This video is not in the playlist" and keeps running. It does not crash.

## 0.13.0

### Patch Changes

- 009c6dc: `aula check`, `aula web` and `aula site` find the projects in the repository folder. A project folder gives one project. A playlist folder gives the projects in its subfolders. These commands do not check a project with `draft: true` unless you pass `--include-drafts`. For each draft that they skip, they print `skipping <folder> because it is a draft (pass --include-drafts to check it)`. You can run `aula check` on a playlist folder. You do not need a shell loop. If every project is a draft, `aula check` exits with code 0.
- 6bc9e13: Remove the heavy lock from the CLI.
  Commands do not wait for `~/.cache/aula/heavy.lock`.
  Add `check` and `script` to the timing command lists in the CLI README and in the documents.

## 0.12.0

### Minor Changes

- d89e44a: Draft projects: `defineProject({ draft: true })` marks a work-in-progress video in a playlist folder. `aula web` and `aula site` leave it out of the project list, and a check over every project of a folder skips it. A command that names the draft folder still runs on it.

## 0.11.0

### Minor Changes

- 7a194eb: Export `loadEngine` and ship `@beff/aula/vitest` (a Vitest `setupFiles` entry that awaits it) so kit tests can construct Mobjects. Kits.md documents the setup, why it is needed (async wasm load, sync Mobject constructors, no teardown), and the manual `loadEngine` fallback. Paragraph-check tests still use `aula check --json` (the CLI loads the engine).

## 0.10.0

### Minor Changes

- 5b770e8: Each finding of `aula check --json` has a stable `code`. Kit findings (`Finding`, `s.warn`) give their own `code`. Assert on `code` in tests, never on `message`.

### Patch Changes

- 3797891: Real-clock `ValueTracker` replay runs in every part of a move also when other objects animate; the closed-object error hints name the tracker pattern; docs for updaters in a move cover streams, ropes without `dt`, and kit helpers that expose rate/opacity trackers (#634).

## 0.9.0

### Minor Changes

- 4fe4f85: Publish only the authoring API. `@beff/aula` has one entry, `.`: `m`, `defineProject`, `defineChapter`, `paragraph`, `say`, `show`, `pronounce`, `embed`, and the types of their arguments. Remove `./run`, `./text` and `./errors`. `@beff/aula-method` exports only `paragraph` and its argument types.

  Delete any engine setup file (`loadEngine` / `initG2p` / `loadTex`). Kit tests use `aula check --json`. The CLI inlines the engine so it no longer depends on the project's `@beff/aula` version. Test a lexicon reading with `aula check --json` (its notes), not `phonemize`.

### Patch Changes

- 0851224: The narrator uses aula-voice 0.2.4. It is the same model as 0.2.2, trained to step 250,000 instead of 150,000. The spectrum of the speech is cleaner: the mel loss goes from 0.2046 to 0.1921, and the STFT loss goes from 0.6538 to 0.6308. The first narration downloads the new model (approximately 21 MB). The word times change: the speech is a little faster.
- 79979e9: Load MathJax with a dynamic `import()` the first time a chapter needs TeX (`m.MathTex` / `m.Tex`), so the web app's main chunk no longer ships it and a video with no math does not download it (#626).
- e6f7286: Docs and the `show: the move has no timing` fix say that each `show` must give its timing, with no default; they drop "usual `25%`", point to one guide in chapters, and give an upgrade search-and-replace (#636).

## 0.8.2

### Patch Changes

- a9b868d: The narrator uses aula-voice 0.2.2. It is the model of 0.2.1, trained to step 150,000 instead of 100,000. The training data now has short clips too (aula-voice#111), so the narrator reads short texts better, for example a heading of one word. The first narration downloads the model (about 21 MB). The word times change: the speech is a little slower.
- 073bc23: `aula check` times moves on the narrator's clock and prints the same timing warnings as `aula preview` and the `aula web` terminal; the player no longer shows them under the video (#612).
- 76b1bc3: Remove the build worker's `POST /warnings` channel and the `aula web` warnings endpoint. Timing warnings stay on `aula check` and `aula preview`; the player still does not show them. Static/Pages builds no longer attempt that POST (which GitHub Pages answered with 405 and crashed the app).
- df826b2: `aula check` warns when text overlaps a painted shape (a closed or filled region, or an image) unless the text lies fully inside that shape. A caption that sits on a box border is a warning; a label drawn inside its chip is not (#618).

## 0.8.1

### Patch Changes

- 763759f: `aula check` and `aula web` stop with a clear error when the project's installed `@beff/aula` version is not the version the CLI was built with, so a mixed-version setup fails at the first command instead of in the browser (#610).
- bdbfd9a: The narrator uses aula-voice 0.2.1. It is the model of 0.2.0 (arm 23, `convnext-src` head) with the same code, trained to step 100,000 instead of 50,000. The sound is better: mel loss 0.2350 to 0.2184, STFT loss 0.7070 to 0.6785. The first narration downloads the new model (approximately 21 MB) into `~/.cache/aula/models/aula-voice/v0.2.1/`. The word times change: the speech is a little faster.

## 0.8.0

### Minor Changes

- 245d322: The narrator uses aula-voice 0.2.0 (run 6, arm 23, `convnext-src` head at step 50,000) on float32 weights. The model learned durations on each token's own sound (aula-voice#81), so aula drops the one-token shift and `FIRST` of #530. Each call still ends 200 ms after its last sound: the last pad holds the silence after the call. Fixes #531. The first narration downloads the new model (approximately 36 MB) into `~/.cache/aula/models/aula-voice/v0.2.0/`. The word times change.
- 5dd4e3e: Move the G2P data (`gb_gold.bin`, `gb_silver.bin`, `spacy_en.bin`, `tagger.bin`, `symbols.txt`, ~10.5 MB) out of the compiled engine into plain files. `aula.core5.wasm` drops from 20.2 MB to 7.2 MB raw (10.3 MB to 2.9 MB gzipped). The engine's `loadG2pData` WIT function takes the five parts, and `initG2p()` (newly exported from `@beff/aula/run`) fetches them and hands them over; call sites that read words (narration, project loading, the build host) call it after `loadEngine()`. Byte-identical phonemization to the embedded build.

### Patch Changes

- c93a3a7: Compile the four spaCy tokenizer patterns lazily (`Tokenizer::from_bin` and `G2p::new()` no longer pay the ~12 ms fancy-regex compiles at construction) and build the Python `\S`/`\w` class tables once per process in `Tokenizer::from_json`, so repeated constructions are nearly free (#601). Also compile `en::G2p`'s two fixed patterns once per process instead of in every construction.

  **Behavior note:** a malformed `spacy_en.bin` now panics on first tokenize instead of returning an error at construction; the bin is trusted build output.

- 789f682: Prebuild `gb_gold.json` and `gb_silver.json` into zero-copy front-coded binary tables (`front_nofence B=32`) so `G2p::new()` avoids runtime JSON parsing and `HashMap` expansion.
- 637beea: Prebuild `spacy_en.json` into a zero-copy binary table (`spacy_en.bin`) so `Tokenizer::from_bin` skips runtime JSON parsing, `HashMap` construction, and rule pattern discovery.
- c93a3a7: Prebuild `symbols.txt` into a zero-copy UTF-8 sorted binary table (`symbols.bin`) so `Tagger` queries symbol IDs in place without allocating a `HashMap<String, u64>`.
- 854fb13: Read `tagger.bin` little-endian `f32` weights directly from `&'static [u8]` instead of copying 6.28 MB into `Vec<f32>` at `G2p::new()`.
- 245d322: The narrator uses aula-voice 0.2.0's `model.f16-text-fp32.safetensors` (f16 weights with the text side in float32). The engine weight file holds one dtype per tensor; the math stays float32. Durations match the float32 release. Fixes #433.

## 0.7.0

## 0.6.2

### Patch Changes

- 4187f0e: `aula preview` and `aula timeline` with chapter names now time only the requested chapters instead of every chapter of the project, hold the heavy lock across the narrator clock and the frame draws in `preview`, and write model cache files through unique temporary folders so parallel animators do not fail when another chapter does not load or when the model cache initializes concurrently (issue #581). `aula check` reports an empty or unpronounceable title, heading or paragraph at its source line, narration errors name the cue text and chapter instead of `"the model gave no phoneme timings"`, and a module import error in another chapter says `stopped by an error in <chapter>: …`.

## 0.6.1

### Patch Changes

- 5d7bd89: `config` and `configs` are in aula's pronunciation lexicon, and the G2P reads the past tense of a dictionary word with a doubled consonant (`capped`, `planned`, `dropped`) or with `-ied` (`carried`, `applied`) from its stem. `aula check` no longer gives a "no dictionary has it" note for these words (issue #575).
- e6594c5: Real-clock `dt` updaters now read per-frame `ValueTracker` (and `ComplexValueTracker`) values during moves instead of only end-of-move values, and Lottie recording now opens and closes dynamic child spans replaced inside real-clock updaters (`become`) during moves. Documented the ambient real-clock stream pattern (pooled dots + animated `ValueTracker`s + fading/draining and removing when finished) in `reference/chapters.md`, `SKILL.md`, and `RULES.md`.

## 0.6.0

### Minor Changes

- c27ccf0: Chapters, `renderScene`, and `aula export` now all run at 60 fps instead of 15 fps (30 fps export), removing stepped motion on 60 Hz displays. In the web app, the build and player now keep only the playing chapter and the next chapter in memory (dropping earlier chapters' Lottie animations and DOM containers while retaining their lengths and narration), keeping browser heap and memory low at 60 fps.
- 180371c: New object `m.Image("pictures/shot.png")`: a picture from a file of the project, an object of the scene that moves, scales, rotates and fades like a shape. PNG, JPEG and WebP are shown as they are, a GIF shows its first frame, and an SVG is a picture. The path is from the chapter file and inside the project folder. `check` reports at the line of the call a file that is missing, outside the project folder, in an unknown format, too large, or whose picture depends on the viewer (an animated WebP, a JPEG with an EXIF rotation, an SVG with text or a script). The picture is an image layer of the chapter's Lottie file, so `aula web`, the site, `preview` and `export` show it, and `aula bundle` and `aula site` carry its file.

## 0.5.1

### Patch Changes

- 511a97e: The Lottie file of a chapter is smaller. The engine leaves out each keyframe that the player draws within a small error (0.01 px for points) without it: a keyframe on the straight line between its neighbours. The first and the last keyframe of a move, the hold keyframes and the keyframes where the encoding changes stay. Calm motion costs about the same at any frame rate, and a fast curve keeps its detail.
- fa9d797: The engine builds the Lottie file of a chapter faster and with much less memory. It writes the file straight to a string, with no tree of values in between, and it reuses the buffers of the frame loop. The files are the same, byte for byte.

## 0.5.0

### Minor Changes

- f811187: New command `aula site <playlist-folder> <out-folder> [--title <text>] [--base <path>]`: a website of a folder of projects, as plain files for any static host. It copies the folder with the packages that its projects import, and writes the web app set to open that tree, with the narrator's weight file beside the page. The order, the titles and the sections are those of `aula web`. The public website is made with it.
- 40229d8: New row `` embed`note`("clips/demo.mp4") ``: a prepared clip (MP4 or WebM video, WAV or MP3 sound with an optional PNG or JPEG picture) plays between two `say` rows while the narration is silent. `check` reads the file header and reports a bad file at the `embed` line; `script` and `timeline` print each clip with its length; `preview` shows the picture of the clip; `export` lays the video and the sound into the MP4 file with `ffmpeg`; `aula web` and the site play the clip on the audio clock.

### Patch Changes

- eebcfa9: The Lottie file of a chapter has at most one keyframe for each property and each output frame in a run of linear keyframes. Before, a part of a move that the engine compressed to half a frame for each sample kept all of its samples, so a chapter with many moving layers grew about 2 times (and more) above 15 fps.

## 0.4.3

### Patch Changes

- 2019c4a: `m.Text` draws the IPA letters of Kokoro and misaki (`ʃ ɹ ɛ ɒ` and the others), the Greek letters and the arrows `↓ → ↗ ↘` with a fallback face, a subset of Noto Sans, where it drew empty boxes. `aula check` warns for a character that no font of aula has, as `no glyph for "日" (a box is drawn)`.

## 0.4.2

## 0.4.1

### Patch Changes

- 58f8ec5: The narrator no longer reads a number pair with a leading zero as a fraction (issue #523). `03/04` was "three quarters"; it is now "zero three slash zero four". A leading zero marks a date or a code, so each digit is said as it is written, with "slash" between the two parts. `3/4` is still "three quarters".

## 0.4.0

### Minor Changes

- 9018a3d: The narrator speaks the title and the headings at the normal speed, as it speaks the paragraphs (#527). Before, they were at speed 0.9, and a short cue, such as a heading, had a quiet extra vowel at its end ("A bank in two columnsE"). The narration of the title and of each heading is now shorter, so the word times, the timeline and the length of each video change a little. No API has a speed now: in `@beff/aula/text`, a script cue (`ScriptCue`) has no `speed`, and in `@beff/aula/run`, the options of the `tts` model (`speak`, `durations` and `encode`) have no `speed`. The engine always gives the model speed 1.

## 0.3.1

### Patch Changes

- 4fbb475: The narrator uses aula-voice 0.1.3: run 1 at step 300,000 (stage 3, the end of run 1), in place of 0.1.2 (step 200,000). On the validation set, the mel L1 is 4.8% lower, the STFT loss is 3.6% lower, and the pitch error is 5.2% lower. The first narration downloads the new model (approximately 34 MB) into `~/.cache/aula/models/aula-voice/v0.1.3/`. The word times change a little.

## 0.3.0

### Minor Changes

- 48f5ad3: The `title` of `defineProject` and the `heading` of `defineChapter` take a plain string or a `say`, so a word there can have `pronounce` (#499). A plain string is the usual form. The cards show the written text, and the narrator speaks the reading. `aula check` gives the errors of a `pronounce` of the title or of a heading at the line of its `say`. `say` returns the new type `SayRow`, and `checkTitle` gives the problems of the title. The method skill says when to use a `say` in a title or a heading.
- ecfa62a: `aula check` prints a note for each word of the narration whose reading is not clear. A word is unknown when no dictionary has it, so eSpeak NG guesses its phonemes (`Lottie`, `Kolmogorov`, `rateFunc`). A word is ambiguous when the context decides its reading and aula's lexicon gives it one reading (`sin`, `cos`, `GB` alone, `*` alone, a time such as `3:00`). A note is one line with the reading that the narrator uses now, the number of uses and the place of the first use. It is not an error or a warning: the counts and the exit code do not change. A word that `pronounce` or the project lexicon decides has no note. `aula check --json` prints the counts, the findings and the notes as one JSON object. `unclearWords` of `@beff/aula/text` gives the words of one text.

### Patch Changes

- af5d7d4: The word times use word numbers, not character places. The engine gives the narrator the words of each cue, and the narrator gives the start of each word. A move now starts on the first word of its `say` also after an emoji or a maths letter such as `𝑥` (#488). A `pronounce` word keeps its time on the written word in all cases. `aula check` gives an error at a `say` whose text has misaki's inline form `[word](/phonemes/)`, because the narrator would read it as phonemes (#492): use `pronounce` to give a word a reading. In `@beff/aula/text`, a script cue has `words` in place of `spoken`, a speech gives `starts` in place of words with places, a narration word has no `char`, and `words(text)` gives the words of a text.

## 0.2.0

### Minor Changes

- 386f408: The project lexicon (`defineProject({ lexicon })`) now applies to the title of the project and to the heading of each chapter, as it applies to each `say`. Before, the narrator read a word of the lexicon in one way in a `say` and in another way in a heading. The title card and the chapter cards show the written words, and the word times stay on the written words. The title and the headings take no `pronounce`: a word that needs a reading there goes in the project lexicon. `narrationScript` of `@beff/aula/text` now takes the project (or `{ title, lexicon }`) in place of the title: `narrationScript(project, texts)`.
- 5eecd91: `defineProject` has a new field, `lexicon`. It is a plain object: each key is a written word, and each value is a reading, the same object that `pronounce` takes (`{ say: "…" }` or `{ phonemes: "…" }`). The narrator speaks the reading at each use of the word in a `say`, in every chapter. The screen, the word times and `aula script` show the written word. The match is the whole word, with marks around it and a possessive (`(aula)`, `aula's`). The case must be the same, but a key that starts with a lowercase letter also matches the word with a capital first letter. For each word, the first that has it gives the reading: `pronounce`, then the project lexicon, then aula's own lexicon, then misaki and eSpeak NG. A kit can export a `lexicon` object, and a project spreads it into its own. `phonemize` of `@beff/aula/text` takes an optional lexicon. `aula check` gives an error at the `defineProject` call when a key is not one word, when a `say` reading is empty, or when a phoneme is not in Kokoro's token table.
- c9d2958: A `say` can tell the narrator how to read one word. Write `pronounce(written, reading)` inside the template: `` say`The file is 4 ${pronounce("GB", { say: "gigabytes" })}.`  ``. The screen, the word times and `aula script` show the written word. The narrator speaks the reading: `{ say: "…" }` is plain text, and `{ phonemes: "…" }` is phonemes from Kokoro's token table. `aula check` gives an error when a phoneme is not in the token table, or when the written part is not one word. Every other `${…}` in a row text is still an error. Use `pronounce` only for a word whose reading changes with the context.

### Patch Changes

- 1d77bda: The narrator uses aula-voice 0.1.2: run 1 at step 200,000 (stage 2), in place of 0.1.1 (step 100,000). On the validation set, the mel L1 is 8.5% lower, the STFT loss is 7.6% lower, and the pitch error is 9% lower. The first narration downloads the new model (approximately 34 MB) into `~/.cache/aula/models/aula-voice/v0.1.2/`. The word times change a little.

## 0.1.1

### Patch Changes

- b9aea98: `m.Union`, `m.Intersection`, `m.Difference` and `m.Exclusion` give Manim CE's points in Manim's order. The engine now uses Skia's path operations (valo-pathops, a Rust port of Skia), then skia-pathops' contour directions and start points, as Manim does. Each outline starts at Manim's corner and has Manim's closing curve of length zero. A `Transform` from a boolean shape now moves as in Manim: when it aligns the points, it drops the closing curves of length zero, as Manim's `align_points` does.
- 04d359c: The estimate of the narration length is now 16.7 characters a second, the rate of the aula-voice narrator. Before, it was 17.4, the rate of Kokoro. The web app uses the estimate for the length of a chapter until the chapter is narrated.

  The docs say what the code does: the web app keeps no narration after an edit, `aula tokens` downloads nothing and uses misaki's G2P, and the skill says that `aula web` builds the video again when a file changes.

- 7b585b9: `m.FadeTransformPieces` follows its rate function and its lag ratio, as Manim CE 0.22.1 does. It is now one transform: the rate applies once to all the parts. Before, each part kept the default rate `smooth`, so a rate such as `t => t * t` gave a different motion.
- ed68588: The narration says many more technical words, symbols and numbers correctly (issue #460). The pronunciation lexicon has about 90 words (for example `YAML`, `Vite`, `README`, `stdout`, `IDE`, `GUID`, `sin`, `Poisson`), and new rules: a symbol alone is said as words (`=>` "arrow", `∑` "sum"), a unit after a number is said as words (`50 ms` "50 milliseconds", `8GB` "8 gigabytes"), and powers, functions, factorials, fractions, times, dates, sizes and amounts are said as words (`x²` "x squared", `f(x)` "f of x", `3/4` "3 quarters", `2026-12-02` "2 December 2026"). An extension (`.ts`) is said with "dot" before it.
- a193868: The Lottie file writes the points of a path to 0.001 px, not 0.01 px. The player draws a curve as the same chords as Cairo, the renderer of Manim CE. With points rounded to 0.01 px, some curves near Cairo's limit (0.1 px) got more chords than in Cairo: Manim's `Arc` had 18 chords, not 16, and its edge was up to 21 levels from Manim's.
- ee2d6a5: A point of a point cloud (`m.Point`, `m.PMobject`, `m.PointCloudDot` and the others) is drawn as Manim CE's camera draws it: a block of whole pixels, with no antialiasing. The camera truncates the point to its pixel and fills from 1 pixel before it to 2 pixels after it, for a width of 4. Before, aula centred the square on the point, so it was one pixel up and left of Manim's.
- e5cb8dc: A closed polygon always ends with a side back to its first vertex, as Manim CE's `Polygram` does. When the last vertex is on the first, this side has length zero. So `m.Polygon(a, b, c, a)` has 4 cubics, and the tip of a zero vector (in `ArrowVectorField`) has 3 cubics, as in Manim.
- db72c7a: The narration says some technical words correctly. A pronunciation lexicon in the engine's text code changes them before misaki reads the text: `CUDA` ("cooda"), `esbuild` ("E S build"), `JSON` ("jason"), `kHz` ("kilohertz"), `Kokoro`, `ONNX` ("onyx"), `rustc` ("rust C") and `WASM` ("wazzum"). A file name such as `package.json` or `Node.js` is said with "dot" between its parts. The CLI and the browser use the same lexicon. The `phonemize` function of `@beff/aula/text` gives the phonemes with the lexicon.
- 08f5f7d: aula has one narrator, aula-voice, so the code for many narrators is removed. The status line of the web app is simpler: on first use it shows the download of the narrator ("downloading the narrator, 12 of 34 MB"), then the cue that it speaks. The numbered start steps and "(longer than usual)" are removed.

  The engine draws a chapter only on its full narration: a cue for the heading and for each paragraph. `renderChapter` with fewer cues than the text, and `chapterNarration` with fewer speeches than cues, are errors now. Before, they drew the chapter up to the narrated end (a prefix). The web app does not use this since it adds each chapter only when all its cues are narrated.

## 0.1.0

### Minor Changes

- 6a79678: The first release of aula on npm. aula is the tool that a coding agent uses to make narrated explainer videos. There are three packages, and they always have the same version:

  - `@beff/aula`: the engine. Chapters and kits import it.
  - `@beff/aula-cli`: the `aula` command. It is one bundle, with the narration, the project bundler and the web app.
  - `@beff/aula-method`: the method. `SKILL.md` has the production steps, `RULES.md` the rules, `REVIEW.md` the review rubric, and `paragraph` the checks of the rules that a program can check.

  The packages need Node 24. They have no native dependency and no install script.

- 6a79678: `aula check <folder> [<chapter> ...]` runs every check that draws no frames. It needs no narration. Errors make the exit code 1. Warnings do not change it.

  - The text rules of the engine: for example, a `show` must come after the first `say` of its paragraph.
  - The picture checks of the engine, after each play: text that overlaps text, an arrow that crosses text, text that is too small or out of the frame, a text that leaves too soon, and two animations of one play that change the same object.
  - The paragraph checks of the kit run one time, with what was on screen at each instant (`p.screen`). A check can ask if a path is a file (`chapter.exists`).
  - A chapter that does not load is an error of that chapter. `check` still checks the other chapters.
  - With chapter names, `check` prints only the findings of those chapters, and one line with the count of the others.

- 6a79678: The engine is a Rust WebAssembly component, in `@beff/aula`. It runs the same in Node and in the browser.

  - It loads on its first use. An import of `@beff/aula` does no async work. Call `await loadEngine()` of `@beff/aula/run` before you call the engine directly, for example in a Vitest setup file.
  - `@beff/aula/text` has the text functions: the narration script, the estimated narration, the timeline and `phonemize`. The text front end is misaki's British G2P, with eSpeak NG 1.52.0 for the words that misaki's dictionaries do not have. eSpeak NG is GPL-3.0-or-later: its license is in `dist/licenses/`.
  - `tts` of `@beff/aula/run` is the narrator's inference engine (`crates/aula-tts`): the aula-voice model, loaded from its weight file, with `speak`, `durations` and `encode`.
  - A chapter is drawn as a Lottie file at 15 frames per second.
  - Errors and warnings are messages that say what is wrong and how to fix it, with a `file:line:col`, the source line, the kit frames and a hint. They have no codes. `@beff/aula/errors` has `AulaError` and the type `Either`.

- 6a79678: The animation API is Manim CE 0.22.1 in camelCase, on the namespace `m` (`m.Circle`, `m.FadeIn`, `m.UP`). It has Manim CE's arguments and defaults:

  - The mobjects: shapes and geometry, arrows and tips, boolean shapes, text (`m.Text`, `m.MarkupText`, `m.Paragraph`, `m.BulletedList`), tables and matrices, braces, numbers, graphs and networks, vector fields, point clouds and `m.ManimBanner`.
  - `m.MathTex`, `m.Tex` and `m.TransformMatchingTex`. MathJax draws the LaTeX in Node and in the browser, with no TeX installation.
  - `m.Code`: source code with syntax highlighting (bat's grammars and themes, in the font JetBrains Mono).
  - The coordinate systems: `m.NumberLine`, `m.Axes`, `m.NumberPlane`, `m.ComplexPlane`, `m.PolarPlane`, `m.BarChart`.
  - All of Manim CE's animations, the updaters, the rate functions, the colours and the constants.
  - The methods of `Mobject`, `VMobject` and `Scene`. A node of the picture has one `m.Mobject`, so `===` compares nodes, and `group[i]` is a submobject.

  The frames match Manim's pixels within a small delta. `packages/aula/test/manim-ce-scope.md` lists the Manim CE names that are out of scope, with the reason for each, and a test compares `m` with the list of Manim CE's public names.

- 6a79678: A project is a folder with `index.ts`. Its default export is `defineProject({ title, storyboard, chapters, theme?, card? })`. The folder also has the chapter modules and the other files of the project. A project imports only the files of its folder and packages, such as its kit.

  A chapter module default-exports `defineChapter({ heading, metaphor, rows })`. `rows` returns a flat list of rows:

  - `paragraph(notes?, check?)` starts a paragraph. A kit adds its own checks with `check`.
  - `` say`text`  `` is the next words of the narration.
  - `` show`note ``25%` ((s) => { … })`` is a move: Manim code that runs on the words of the  `say`above it. The second template is its timing: a share of the`say` (`` `25%` ``) or seconds (`` `3s` ``). Every move gives its timing. To upgrade an old project, add `` `25%` `` after each note that has no timing, then check each move with `aula preview`.
  - `` show`note ``25%` `` with no function is an open move. `aula check` counts it.

  The text of each row is a tagged template on the line of its call, so `grep` gives the script, and each finding has a `file:line:col` address. aula reads the text and the notes without the animation code. It runs a move only when it draws, and it runs each move one time, as Manim's `construct()`.

  The engine sets the length of each move from its timing: the parts of a move (each `s.play`, `s.wait` and `s.fadeAll`) share it in proportion to their Manim lengths. When a move needs more time than its `say`, the narration waits for it.

  `m.card` draws the title card, the chapter cards and the docked heading, and `m.theme` is the default theme. A project can give its own `card` and `theme`.
