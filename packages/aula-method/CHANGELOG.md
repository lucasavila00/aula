# @beff/aula-method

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

## 0.63.0

### Minor Changes

- e066bb3: `aula check` finds a word that can be a name or another word at each place where its capital letter does not say which one.

  **Before:** the warning `sound-unclear` was only for the first word of a sentence, such as "Lee llegó tarde."

  **Now:** it is also for a word after a colon, a dash (`—`) or an opening quotation mark, such as "Ana pregunta: Lee llegó tarde.", and for each word of a heading or a title where each word has a capital letter, such as "How to Polish the Table".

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

- 05ddba6: A word with no number and no sign is said as it is written, or it is the error `say-unclear`.

  **Before:** aula put other words in the place of short words with no point. `The ie suffix is common.` was "The that is suffix", and `Mr Lee` was "Mister Lee". `R$ 1,5 milhões` was "um vírgula cinco milhão de reais".

  **Now:**

  - A short form is an error with and without its point: `Mr`, `Dr`, `etc`, `ie`, `eg`, `dept`, `approx`, `Gen`, `min`. The list has about 270 forms for each language.
  - A short form that is also a word of a dictionary is an error only with its point: `art.`, `no.`, `fig.`, `mar.`. `art` stays "art".
  - The error gives a line to copy for each meaning: each full word, and the letters themselves with their sounds when people also say them.
  - `R$ 1,5 milhões` is "milhões", and `R$ 1,5 milhão` is "milhão". `R$ 1,5 mi` asks which one.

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

- fb17f4c: A word whose sounds can be wrong is the warning `sound-unclear`, and the severity `note` is gone.

  **Before:** a first word that can be a name ("Lee llegó tarde.") was the error `say-unclear` and stopped each command. A word that aula does not know was the note `unknown`, and a word that it is not sure of was the note `unsure`.

  **Now:** the three are one warning, at the line of the `say`, one time for each word of a video. It has the sounds to copy:

  ```text
  12:5 warning[sound-unclear]: "Lee" is the first word, and can be a name: the voice of aula says pronounce("Lee", { ipa: "ˈlee" }); the name is pronounce("Lee", { ipa: "ˈli" })
  ```

  - No command stops because of it. With `"warningsAreErrors": true` it is an error, as each other warning.
  - The count lines have no notes: `one: 0 errors, 1 warning`.
  - The field `notes` of `aula check --json`, and the fields `notes` of the video and of a chapter and `unclear` of an item of `aula timeline --json`, are gone. The warnings are in `findings`. The `notes` of a paragraph stay.
  - `say-unclear` is only for a text with no clear words, such as `1024 files` or `x²`.

- 8650e65: **`aula check` and the builds give the error `say-unclear` for a first word of a sentence that is a name or another word.**

  **Before:** in a Spanish video, "Lee llegó tarde." was spoken with the verb "lee" (reads), and not with the name. `aula check` said nothing.

  **Now:** `aula check` stops, and you choose:

  ```text
  error[say-unclear]: "Lee" has 2 readings
    1. pronounce("Lee", { ipa: "ˈlee" })
    2. pronounce("Lee", { ipa: "ˈli" })
  ```

  The rule is the same in English, Portuguese and Spanish. In English it finds, for example, "Nice won the match." and "Reading is a town in England."

- db291f7: **A theme says which cards the narrator speaks: `speakTitle` and `speakHeadings` of `theme.narration`. The method turns the headings off.**

  **Before:** the narrator always read the title of the video and the heading of each chapter.

  **Now:** `speakTitle` and `speakHeadings` decide it. `m.theme` has `true` for both. `method` has `speakHeadings: false`: the card of a chapter shows its heading in silence. To hear the headings again, give `narration: { speakHeadings: true }` in your theme.

  - The first sentence of a chapter must be clear without its heading (Scripts 9 of the method). Read the script with `aula timeline --words`.
  - `aula timeline` says `(card, not spoken)` for a silent card, and it has a row for the title card. `--words` has a line `--- 2. Words become times (card, not spoken) ---` before each chapter.
  - The music rises under a silent card, and it is low again at the first word.
  - In each video, the silence after the title and at the end of a chapter is 1 second. Before, it was 1.7 seconds after the title and 2 or more at the end of a chapter. `paragraphPauseSeconds` of the last paragraph still sets the pause at the end of its chapter.

- 883d7eb: **When a word or a number has more than one reading, the error gives each reading as a line that you can copy.**

  **Before:** the error `say-unread` said that a text was not clear, and you wrote the sounds yourself:

  ```text
  error[say-unread]: say: "200" is not clear: the number is "duzentos" or "duzentas", and aula does not know the gender of its noun
    fix: write "duzentos" or "duzentas" in words; or, to keep "200" in the captions, give its sounds: ${pronounce("200", { ipa: "…" })}
  ```

  **Now:** there is one error, `say-unclear`, in place of `say-unread`. When aula knows the readings, each line works as it is:

  ```text
  error[say-unclear]: "200" has 2 readings
    1. pronounce("200", { ipa: "duˈzẽtʊs" }) for "duzentos"
    2. pronounce("200", { ipa: "duˈzẽtɐs" }) for "duzentas"
  ```

  - When aula knows no reading (a formula, `10-20`), the error says what to write, as before.
  - For the title, each line is an entry of the video lexicon.
  - A note (`unknown`, `unsure`) also has its line, with the sounds that the voice gives the word. `aula check --json` has them in `ipa`.

- 7d86cad: aula reads a number, a unit or a currency from its own characters only, and with two readings `aula check` asks the author.

  **Before:** the rule of each form looked at the words beside it and picked. `This 16 GB stick is full.` was "gigabytes", `In 1945` was a year, and `200 casas` was "duzentas".

  **Now:** each of these forms is the error `say-unclear`, with a line to copy for each reading:

  - An English unit or currency: `16 GB`, `$5`. Write `16 gigabytes` or `5 dollars`.
  - A unit with no number: `the kg`.
  - An English number of three or four digits with no comma: `1945`, `404`, `110`. `1,945`, `200` and `May 1968` are clear.
  - An English range (`10–20`), an English decimal with two digits (`3.14`), `007`, and `5 m`.
  - An English day with no year or ending: `May 2`. `May 2, 2020` and `May 2nd` are clear.
  - A Portuguese or Spanish number with a gender: `200`, `21`, `1938`, `½`. Write the words.
  - A round number of millions in Portuguese and Spanish: `4.000.000`. Write `4 milhões de livros`.
  - The Spanish `1.º` and `3.º`.

  These forms have no line to copy, and the error says what to write: `2 May 2020`, `World War I`, `1914-1918`, and in Portuguese and Spanish `2½` and `I`.

  An English date is said with the month first: `2020-05-02` is "May the second, twenty twenty".

  `Press Z!` is not an error any more. `5!` and `n!` stay errors.

### Patch Changes

- 72126c7: **One install of aula-cloud can have projects in English, Brazilian Portuguese and Spanish.**

  **Before:** an install had one language for all its projects, `videoLanguage` of its config, and it could only be `en`. The build of a project in another language failed.

  **Now:** each project has the language of its `aula.json`, as on your computer. Nobody sets a language in aula-cloud.

  - Remove `videoLanguage` from `aula-cloud-bff.jsonc`: the frontend server does not start with it.
  - The MCP tool `voices` gives the voices of all the languages, and each one has its language.
  - `aula build-cloud` has no option `--language`.

- 1ad6100: aula says "a 16 bit format" and "a man-o'-war" as they are written.

  **Before:** in "a 16 bit format", aula took the word "bit" for the sign of a unit and said "sixteen bits format". It did the same with "mol" in Portuguese and Spanish, and it refused "5 bar". It also refused "man-o'-war", "Will-o'-the-wisp" and "rock-'n'-roll".

  **Now:** when the text has the name of a unit, and not a sign, the name stays as it is: "16 bit" is "sixteen bit", and "16 bits" is "sixteen bits". A sign still gets its word: "a 16 GB stick" is "a sixteen gigabyte stick". A word can have a hyphen and an apostrophe side by side.

- 980f50f: **Before:** aula read some formulas aloud, and a word beside one letter could become mathematics: "No es tan a menudo" was spoken "No es tangente a menudo".

  **Now:** a word is always itself, and aula does not read mathematics or chemistry. A formula in a `say` is the error `say-unclear`: `y = 3x + 2`, `x²`, `f(x)`, `H₂O`, `10²³`. Write the words ("x squared"), or keep one written word in the captions with `pronounce`. Numbers are read as before, with a sign (`~40`, `12×`), a fraction (`½`) or a unit (`9.81 m/s²`), and so is a Greek letter alone (`π`).

  - A text with a sign as in a formula is an error too: for `Ctrl+C`, write "Control C".
  - A hyphen or an en dash between spaces is an error too. Write `—` for a pause, and `10–20` for a range.

- e44ab87: Say captions in the help of `aula export` and in the method docs.

  **Before:** they said "subtitle track" for the caption track of the MP4 file.

  **Now:** they say "caption track".

- 9b9f478: **A chapter card that nobody speaks now stays as long as the voice would need to say its text.**

  **Before:** each silent card had 1.4 seconds, for a heading of one word and for one of eight words.

  **Now:** a silent card has 0.8 seconds, in which it comes in, plus the predicted length of the speech of its text. The first word still comes 1.1 seconds after that. aula predicts the length with its own voice, for each narrator, and makes no sound.

  - `heading.end` of a card of a project has the new time.
  - A video with silent cards gets longer.

- 2cce537: A chapter title that is too wide for one line is now cut into two lines, with the rule that cuts the captions.

  **Before:** the card had each title on one line. "Una petición se convierte en un video" went from one side of the frame to the other, and a longer title got smaller.

  **Now:** a title that is wider than two thirds of the frame is in two lines, at the full size: "Una petición / se convierte en un video". The card of the intro does the same. A title that is too long for two lines gets smaller. A card of your own does not change.

  `m.chapterCard` takes the language as its last argument: `m.chapterCard(title, kicker, heading.theme, heading.language)`.

- aa3cce8: **Before:** Jorge, the Spanish voice of aula, said "ll" and "y" as most of Latin America does: "calle" was `ˈkaʝe` (aula-voice v0.0.3-jorge).

  **Now:** he says them as in Buenos Aires, with "sh": "calle" is `ˈkaʃe`, and "yo" is `ˈʃo`. "hielo" stays `ˈʝelo` (aula-voice v0.0.4-jorge). In your own readings for Spanish (`lexicon`, `pronounce`), write `ʃ` for "ll" and "y".

- b8c50bd: The line `fix:` of the warning `sound-unclear` says that the warning comes from aula, whatever the narrator is, and why it is a good idea to give the sounds of the word.

  **Before:** "listen to it with aula speak, then give its right sounds with pronounce or in the video lexicon"

  **Now:** "aula gives this warning whatever the narrator is, and a word that is hard for aula is usually hard for other voices too: listen to it with aula speak, then give its right sounds with pronounce or in the video lexicon, and each voice is likely to say it right the first time"

- be50e02: The player has two more speeds: 2.5× and 3×. While the menu of the player is open, a click or a tap beside it in the player only closes the menu: it does not pause the video or press a button.
- 29e71e9: `aula preview` draws the card of each chapter, and `aula timeline` lists it:

  - `aula preview` writes `stills/card.png` for each chapter, and the sheet of the stills has it. Before, only the title card of the video had a still.
  - `aula timeline` prints the card as the first row of a chapter: `4    0.0s Double the side (card)`.
  - The still of a card with a short heading shows the card after it came in, not in the middle of its fade.

## 0.62.1

### Patch Changes

- c29501a: The reference of the narration says what the step from a text to words is: the front end of the voice.

  **Before:** it said that aula writes numbers and signs as words, and not why.

  **Now:** it says that the model of the voice learned only from the words of this step, and that the step is a convenience: it never chooses a meaning for the author.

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

- c0eff72: aula reads a number or a sign aloud only when its form has one meaning. Another form is an error of `aula check`.

  **Before:** aula took one meaning of `5m` ("five m"), `12x`, `50000`, `$ 20` in Spanish ("veinte pesos"), or `200` with no noun in Portuguese and Spanish ("duzentos"), with no message or only a note. Some common forms had wrong words: `9.81 m/s²` was "nine point eight one m s squared".

  **Now:** a form with more than one meaning is the error `say-unread`, which says why the form is not clear and what to write: `5 m`, `12×`, `50,000`, `US$ 20`, "duzentas". More forms with one meaning are read, for example `9.81 m/s²`, `pp. 5–7`, `sin(30°)` and `World War II`. The note `ambiguous` of `aula check` is gone.

  [Pronunciation](https://github.com/lucasavila00/aula/blob/main/packages/aula-method/reference/narration.md#pronunciation) has the two tables.

- 5364616: A type error (`TS<number>`) stops `aula build` and `aula export`.

  **Before:** only `aula check` stopped at a type error. `aula build` and `aula export` gave a warning, and wrote the site or the MP4 file.

  **Now:** a type error is an error of `aula build`, with `--prebuilt` too, and of `aula export`. The exit code is 1, and they write no site and no MP4 file. A build in aula-cloud fails too. `aula preview`, `aula timeline`, `aula speak` and `aula draw` continue to give a warning.

### Patch Changes

- 88b0136: `aula build` speaks only the sentences that changed.

  **Before:** when one sentence of a paragraph changed, a build with no `--prebuilt` spoke all the sentences of the paragraph again. A new pause between the sentences did the same, and a build that stopped in the middle of a paragraph lost the sentences that it finished.

  **Now:** a change of one sentence speaks one sentence, a new pause speaks none, and a build that stops keeps each sentence that it finished. After a build with `--prebuilt`, a build without it speaks no sentence again. The times and the loudness of a video are the same as before.

- 0fc8993: aula cuts a text into sentences, and the voice makes a pause between two sentences.

  **Before:** aula guessed if the point of a short word ends the sentence. "The U.S. Army" and "J. Smith" had a pause in the middle, and "at 9 a.m. Then we go." had no pause.

  **Now:** the next word decides. A small letter goes on ("the U.S. dollar"), and a word such as "The" or "Then" starts a new sentence. When both are possible, `aula check` gives the error `say-unread` with the words to write: "the US Army", "J Smith".

  Titles such as "Gen." and "Sen." are read before a name, and so is "9 a. m." in Spanish.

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

- 85e46b0: `--isolation`, `--cloud` and `aula daemon` are in the table of the commands, as each other option and command.

  **Before:** The program took these options out of the arguments before it read the command. So `aula nope --isolation process` said that `--isolation` is for the commands that run the code of a video, and not that there is no command `nope`. These errors had no fix. `aula help` did not list `aula daemon`, and `aula daemon --help` was an error.

  **Now:** One parser reads all of them, and each error has one form: `error[wrong-argument]: aula install takes no --cloud`, with the fix `` run `aula install --help`  ``. `aula help` lists `aula daemon <status|stop>`, and it has a help text. `build-cloud` is always in the sandbox, as before, and takes no `--isolation`.

## 0.60.0

### Patch Changes

- 380e586: A count or a step that is wrong is an error at your line, before the engine makes the curves.

  **Before:** `m.Arc`, `m.RegularPolygon`, `m.Star` and `m.DashedVMobject` had no limit of 100 000 curves. A count of -1 became 4 294 967 295 and stopped the engine, and 2.5 became 2. A `tRange` with a step of 0 did not end.

  **Now:** A count of the author is a whole number up to 100 000, and the step of a range is more than 0 and gives at most 100 000 values. The error names the call and the argument: `RegularPolygon: n must be a whole number >= 3; got the number 2.5`.

  A path of many curves also keeps its shape when it gets more curves. Before, `insertNCurves(40000)` on a line of 60 000 curves cut off the last 28% of the line.

- ccf0e31: Each number that a video gives to the engine must be finite.

  **Before:** `NaN` or `Infinity` passed `aula check` in many calls, such as `m.ArcPolygon`, `m.SurroundingRectangle`, `applyMatrix` and `m.ValueTracker`. The object had a wrong place, or did not show.

  **Now:** It is an error at your line, with the call and the argument: `ValueTracker: value must be a finite number; got the number NaN`. A function that gives such a number back to `applyFunction` is an error too. `plot` continues to leave out a place where your function has no value.

  With `colorscale`, `plot` now also gives each curve its own colour when the function has no value at some places. Before, the colours after such a place were those of other curves.

- c0260cb: **Before:** the Spanish voice of aula was Dora (`aula/dora-es`), at 24 kHz.

  **Now:** it is Jorge (`aula/jorge`), at 48 kHz. He learned from the same speaker as George, and he knows the meaning of the words. This is an early version of his voice. If a Spanish video names `aula/dora-es` in its theme, write `aula/jorge`. aula makes the Spanish speech again one time. His voice file has 38.8 MB; that of Dora has 26 MB.

- 5e0b9fa: `aula timeline` prints an error in the same way as `aula check`.

  Before: an error in a file that the chapter imports had a line and no file, and its second line started too far to the left.

  ```text
  ## 1
                1:7 error[thrown]: kit broke
      caused by: why
  ```

  Now: the file is above the error, and each line starts at one column.

  ```text
  ## 1
                kit/box.ts
                  1:7 error[thrown]: kit broke
                      caused by: why
  ```

  - A fix of two lines has its second line below its first one, in each command.
  - `aula timeline` and `aula preview` print the fix of a type error one time, also when another finding has the same fix.
  - `aula timeline` shows a control character in a fix as its code (`\u{1b}`), as the other commands do.

- 2cfef66: The error of a voice that cannot speak gives the correct reason and the voices that you can use.

  Before: `aula export --speech-server <url>` with a Portuguese voice in an English project said that the server does not have the voice. With no `--speech-server`, the error said that each voice that is not of aula is of aula-cloud.

  ```text
  error[voice-not-on-server]: the video one has the voice acme/lia, but the speech server does not have it
  fix: give one of these voices: aula/george, acme/emma
  ```

  Now: `aula export`, `aula speak`, `aula build --prebuilt` and `aula build-cloud` find the same reasons and give the same facts.

  ```text
  aula.json
    12:5 error[voice-language]: theme.narration.narrator: "acme/lia" speaks pt-BR, and the project is in en
         fix: give a voice that speaks en: aula/george, acme/emma
  ```

  - Each voice that cannot speak has its own error. Before, a command gave only the first one of a video.
  - An error of a voice of a theme has the file and the line of the video, also in `build.json`.
  - `aula speak --text` asks the speech server for its list of voices one time, and not two times.

- 0d3eb9c: `aula check`, `aula timeline` and `aula preview` show each error, warning and note that they count, one time.

  **Before:** The counts, the text, `--json`, the exit code and the `next:` line could say different things. For example, `aula check --video one 1:9` checks one paragraph, and an error was in the other one:

  ```text
  one: 1 error, 0 warnings, 0 notes
  project: 1 video, 1 error, 0 warnings, 0 notes
  next: fix the first error of each file, then run aula check --video one
  ```

  **Now:** The error is there, because it stops the time of the whole chapter:

  ```text
  chapter.ts
    13:84 error[bad-argument]: runTime: runTime must be a number of seconds > 0; got the number -1
  one: 1 error, 0 warnings, 0 notes
  project: 1 video, 1 error, 0 warnings, 0 notes
  next: fix the first error of each file, then run aula check --video one
  ```

  - With `<chapter>:<line>`, the commands show and count each error of the chapter, and no warning, note or open move of another paragraph.
  - A chapter or a paragraph that you name two times (`2 2`, `2 2:11`) is in the output one time.
  - An error in a file that more than one chapter imports is one error of the video. Before, it was one for each chapter.
  - `aula preview` prints its warnings and notes, at most 5 of each code. Before, it only counted them. After an error of the thumbnail, it also prints the other findings, the folders that it wrote and the count line.
  - `next:` gives `aula check` when the errors are of more than one video or of the project. There is no `next:` line when only the project has warnings.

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

- 1eafad6: A sentence can have more than 22 words. The only limit of a sentence is 250 sounds and marks: about 46 usual words in English, 42 in Portuguese and 40 in Spanish.

  - The error `sentence-too-long` gives the number of sounds and the number of words of the sentence. Each voice has the same limit, and `aula check` finds the error with no voice.
  - A sentence that is too large for the model that finds the sounds gives this error too, with its line, and no longer the wrong error `paragraph-no-spoken`. The code `g2p-read-error` is gone.

- 7762271: A command continues after a TypeScript error, and only `aula check` blocks on it.

  **Before:** one type error stopped each command that loads a video. The output had only the type errors.

  **Now:** the code runs, and the command gives all its results. The type error shows one time, at its line and above the other findings.

  | Command                                                      | A type error is                                |
  | ------------------------------------------------------------ | ---------------------------------------------- |
  | `aula check`                                                 | An error, together with all the other findings |
  | `preview`, `timeline`, `speak`, `draw`, `export` and `build` | A warning                                      |

  With `"warningsAreErrors": true` in `aula.json`, it is also an error of `export` and `build`.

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

- 370ded9: A speech server gives the price of each voice and the cost of each sentence.

  **Before:** a speech server, the HTTP server that speaks the voices that are not of aula, said nothing about money.

  **Now:** each voice of `GET /voices` has `dollarsPerMinute`, and each sound of `POST /speech` has the header `Speech-Cost-Dollars`. The two are required, and a free server gives `0`. `aula export` and `aula build --prebuilt` with `--speech-server` print the new sentences and their cost at the end: `12 new sentences, $0.05`. The MCP tool `voices` of aula-cloud gives the price of each voice. After the new status `402`, the person is over a limit of speech: the command stops, shows the text of the server, and does not ask again.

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

- e07975c: The lowest effort level of the video skill is now `quick`, not `fast`.

  **Before:** "a draft" in a request selected this level.

  **Now:** "quick", "fast" or "rough" selects it. A draft is a draft of aula-cloud, and says nothing about the level.

- f2a53a2: A reading of a word is its exact sounds in the International Phonetic Alphabet (IPA), and each speech server gets them.

  **Before:** you corrected how a voice says a word with another spelling: `pronounce("nginx", { say: "engine x" })`. Some sounds and stresses have no spelling. A speech server got only a text, with that spelling in it.

  **Now:** you write the sounds: `pronounce("nginx", { ipa: "ˈɛndʒɪn ˈɛks" })`, and the same in `theme.narration.lexicon`. `{ say }` is an error. `aula check` gives an error for a sound that the language does not have. The page Narration of the method has the sounds of each language.

  `POST /speech` has the new list `ipa`: the place of each word with exact sounds, and its sounds. The words come from the author and from the lexicon of aula. The text keeps the normal spelling. **A speech server must read `ipa`.** The name of a kept sentence includes `ipa`, so aula and aula-cloud make each sentence again one time, and a server that costs money takes the money again.

  The `'s` directly after a word of `pronounce` is spoken too: before, the voice left it out.

- 58d332e: Each member of an organization makes a narration URL for one hour, and speaks with each voice.

  **Before:** only an admin of one organization made a narration URL, with a name and a number of days. The server kept a row for each URL, and the web app had the page **Narration URLs**.

  **Now:** the MCP tool `make_narration_url` has one input, the address of the organization. Each member can call it. The URL works for one hour, while its person is signed in and is a member. It opens the voices of aula too, and the speech counts for its person. The server keeps nothing. The tools `narration_urls` and `expire_narration_url`, and the page **Narration URLs**, are gone.

  `aula-cloud-bff.jsonc` must have one new setting in `limits`: `speechCallsPerPersonPerHour`, the sentences that one person can ask for in one hour with narration URLs.

  `aula build --prebuilt` and `aula export` ask for the list of the voices again when the server is busy, for at most 2 minutes. A restart of the server does not stop them.

- 6800660: The focus of the camera changes with a softer curve and has a weaker blur. When the play has no `rateFunc`, a change of the focus follows `easeInOutSine` (before: `smooth`). This is for `s.camera.autoFocus`, `s.camera.focus.animate` and `m.Restore(s.camera.focus)`. The start value of `blur` is 0.35 (before: 0.5).
- 68d3613: `aula speak` keeps the sounds that are made, and a finding of a picture does not stop it.

  **Before:** an `embed` or a `show` with an error stopped the command. One chapter with an error stopped all the chapters. When the speech server refused one sentence, the command wrote no file, although the other sentences were spoken and paid.

  **Now:** the command speaks each chapter whose text can be read. An error of the text stops only its chapter. The sentences that are spoken get their files and their page. Then the command prints the errors, and the exit code is 1. After a type error, `speak`, `export` and `build` say what the new sentences cost.

  An error of a `show` or of an `embed` does not stop the read of the chapter: `aula check` gives all the errors of these items at one time.

  With `--isolation sandbox`, the error of a path outside the current folder says which folder the command can use, and how to go on.

- 6013777: `aula timeline --words` prints only the spoken words: the number and the heading of each chapter, then the text of each paragraph of the script. It has no notes, times, sources or findings.
- b342fa7: The speech server of aula-cloud speaks the voices of aula too, for example `aula/george`. So a program that knows only the contract of the speech server can use each voice of the install. The `aula` program still speaks its own voices itself, and ignores them in the list of a speech server.

## 0.57.2

## 0.57.1

### Patch Changes

- e3d8490: `aula check` gives an error of a theme one time, as a finding of the project: `--json` has it with no `video`. The line "a, b: not checked" is gone. When only the project has errors in a check of more than one video, the `next:` line says `aula check` with no `--video`.
- e4e3a88: While aula-cloud makes an MP4 file, the MCP tool `download` answers with the state of the file and says when to call it again. Before, it refused, and the agent called `run` to wait. `retry`, `export`, `run` and `git push` now name the tool that gives the result: `draft`, `project` or `download`.
- e3ad3ab: **aula-cloud builds a project whose `aula.json` has no `cloud`.**

  **Before:** the server refused such a project before the build. The author added `cloud`, pushed again, and only then got the errors of the videos with no `linkId`.

  **Now:** a build of aula-cloud has its own address, so it does not need the field. A video with no `linkId` is the error `link-id-missing`, with the line to write. `aula check --cloud <origin>` also gives this error.

- 9b6af4b: `aula export` makes a video of 1920×1080 pixels when you give no `--resolution`: the same size as aula-cloud. The check `picture-too-large` measures a picture at this size.

  `aula export --captions picture` always draws the captions in the picture, also when the theme has `captions.on: false`. aula-cloud does the same for a download with the captions in the picture.

- 7e14871: **The check of the step "Script and storyboard" is `aula timeline`.** `aula check` and `aula build` give an error for each `show` with no function, so they come when each move has its animation. At a text gate, the person reads the script as `aula timeline` prints it. A video is done when `aula check` has no error.

## 0.57.0

### Patch Changes

- a53cc76: `limit-scene` is an error for each scene over 1 MB after gzip: also for a thumbnail, at its `AulaThumbnail` call, and for `aula draw`. `shuffle` gives the same order in each thumbnail, so two videos with the same thumbnail share one file. `renderScene` takes the fonts and the ink of `project`, and throws an error for a scene over the limit. `walkChapter` and the option `drawOnly` of `renderChapter` are gone.
- 61c75f8: The background process keeps the type checker of the 10 projects used last. Before, it kept one for each project that had a command in the last 10 minutes, and 12 small projects used about 500 MB.
- dd92437: Five changes of the page of a video in aula-cloud and of the player.

  - **The Article and the Markdown have one scroll.** Before, the page scrolled and the text in it scrolled too. Now the text has all the window below the top bar, and only the text scrolls. The issues and the comments show in the views **Video** and **Slides**.
  - **The button Download of a video opens the dialog Download video**, the same one as in the menu of the video. Before, it opened the tab **Downloads**. The tab no longer has a filter for one video (`?video=`).
  - **Download video says where an agent can make the file**: on its computer, up to 4K, or on aula-cloud, up to 1080p. The prompt has the rule to choose. **Share** of `METHOD.md` and the MCP tool `export` have the same rule.
  - **Info of the player always shows the version of aula, the version of aula-voice and the commit**, with each voice and in each place. Before, it showed "Made with aula." and the voice. The bug report has the same three facts.
  - **On a phone, the name of a draft is in the line below the top bar**, in full. Before, the bar had space for only one letter of it.

## 0.56.2

## 0.56.1

## 0.56.0

### Patch Changes

- 0760314: The clip of an `embed` is drawn below screen space. The notice and each object of `s.addFixedInFrameMobjects`, such as a logo, stay over the clip in the player, in the MP4 file of `aula export` and in the stills of `aula preview`. While a clip with a picture shows, no part of the world shows, also not in the notice band.
- 13b029b: An error of the theme of a playlist shows and counts one time in `aula check` and `aula build`, and its line names each video that was not checked. In `aula check --json` this error has no `video`. An unknown rule id, or a wrong option of a rule, in a theme shows at the file of the theme, not at the title of the video in `aula.json`. A wrong field of a theme names the file one time and gives its fix.
- 2f59a1a: The balance of the music now fits the voice that speaks. aula measures the mids and the highs of the voice in each chapter. Where the music is less than 15 dB under the voice, it goes down, by 10 dB at most. Before, the music had one fixed equalizer for all voices, and it is gone: each video sounds a little different.
- 9991f9c: A command stops only for an error in a part of the project that it uses. `aula draw`, and a command on another video or chapter, now work when `aula.json` names a chapter, a thumbnail or a theme that is not there yet. A missing `linkId` stops only `check` and `export` of the whole video, and `build`. When the theme of one video does not load, `aula check` and `aula build` now also give the findings of the other videos, and the last line of `aula check` names the first video with an error.

## 0.55.1

## 0.55.0

### Minor Changes

- a5518e0: The rules `project-layout` and `project-import` are gone. A theme that sets one of them must remove the line. `aula.json` names the files of each video, and the error `import-outside` stops an import that leaves the project. The method still recommends one folder for each video.

  - `@beff/aula-method` no longer has `projectLayout` and `projectImport`.
  - `ProjectFacts`, the argument of the hook `project` of a rule, has only `files`. `themes`, `modules`, `videos` and `imports` are gone, with the types `ProjectModule`, `ProjectVideo` and `ProjectImport`.

### Patch Changes

- 8751eb8: The fade at the end of a chapter hides only the picture of the chapter. The notice and the logos (`s.addFixedInFrameMobjects`) stay on the screen. Before, they faded too, and they came back in one frame at the start of the next chapter.
- 2e40a3e: The narration of a video is at most 1 hour, by the estimate of its text: the characters at the rate of the language, the pauses, and 1 second or more for each sentence. More is the error `narration-too-long`. aula finds it before it asks a voice for the video.
- d1714d3: The method names only what exists: the picture review compares the recurring objects of a chapter with the picture of `asset-examples.ts`, and not with a `storyboard` header. The page of the CLI no longer names `mix`.
- 5ef32da: The skill `aula-video` links to "When a new agent pays off" of `METHOD.md`. It does not repeat its reasons.

## 0.54.0

### Minor Changes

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

- b458ff9: **Before:** a server that shows videos ran three commands for one build: `aula build --json-metadata`, `aula narrate` and `aula mix`. It gave the speech from one command to the next, and joined their records.

  **Now:** it runs one command, `aula build-cloud <out> --language <language> --cloud <origin> --speech-server <url>`. The command checks the videos, speaks the sentences that the asset cache does not have, and saves all that plays the videos in `<out>`, with one record, `build.json`. It always runs in the sandbox. `aula narrate`, `aula mix` and `--json-metadata` are gone.

  The files that aula downloads are in the folder `cdn/` of the asset cache, and the code of a video in the sandbox reads only that folder.

  For aula-cloud: the server keeps one asset cache for all builds in the volume `builds`, so a build speaks only the new sentences, also after a build that failed or stopped.

- 9dc9dc9: New command `aula draw <file.png>`: it reads code from stdin and draws one object, an icon or a component, into one PNG file. The picture is a full frame with the theme of the project. The code can import the files of the videos and the kit, and an error has its line in the code.

  ```sh
  aula draw scale.png <<'EOF'
  import { m } from "@beff/aula";
  import bicycle from "./bikes/bicycle.svg";

  export default () => m.Image(bicycle, { height: 3 });
  EOF
  ```

- b42bb42: A chapter can move the camera to a part of the picture, with the names of Manim. Before, a chapter had only the slow motion of the whole picture.

  ```ts
  s.play(s.camera.autoZoom([valve], { margin: 1 }));
  s.play(s.camera.frame.animate.moveTo(pump));
  s.play(m.Restore(s.camera.frame));
  ```

  - `s.camera.frame` is the part of the scene that the screen shows. It is only set: it has `moveTo`, `shift`, `scale`, `set({ width })`, `animate` and updaters, and no call that reads it.
  - The rules `layout-tiny`, `layout-frame`, `notice-overlap` and `caption-overlap` read the size and the place of a text on the screen. A text has one finding for each view of the camera.
  - The facts of a rule have `stage.camera.frame`, `screenBox` and `screenFontSize`.

- 705af15: The method says better when a video uses the light, the camera move or the zoomed camera, and when it does not.

  - `RULES.md`, Storyboards 9: most moves need none of them. First remove the parts with no job. After the first preview, look at the still, and remove a light or a camera move that does not help. It is not the only move of a paragraph, and the camera does not repair a small text.
  - `REVIEW.md`: the picture review has an item of its own for this, "Where to look".
  - `reference/chapters.md`: the example of `autoZoom` has a margin that leaves room for the captions.

- da03b5b: The title of a chapter no longer stays on the picture. The chapter card has a new look: "Chapter 2" is above the title, in the language of the project ("Capítulo 2"), and there is no line below it. The card fades out before the first word of the chapter. Before, the title moved to the top left, got the number "02 / 05" and stayed to the end of the chapter.

  - `m.dockedHeading`, `m.NUMBER_GAP`, `heading.chrome` and the theme values `docked`, `dockedSize` and `numberSize` are gone. The colour and the size of the notice are `noticeColor` and `noticeSize`.
  - `s.addFixedInFrameMobjects(logo)` puts an object in screen space: the ambient motion does not move it, and `s.fadeAll` leaves it. Use it in place of `heading.chrome`.
  - `Heading` has the field `language`.
  - `layout-frame` has no rule for the title: the safe area is the same on the four sides.
  - A fact of the stage has `fixedInFrame` in place of `chrome`.

- 0b3e965: New command `aula export-cloud <video> <file.mp4>`: it makes the MP4 file of a video from the files that a build saved, for a server. It loads no project, runs no code of the video and makes no speech. The file has at most 1080p and 60 frames each second.
- 1f03bbb: The method says when to use the focus of the camera, and `aula check` finds a blurred text that the narrator says.

  - `RULES.md`, Storyboards 9: the light is for a part whose rest the viewer still needs. The focus is for a part whose rest the viewer does not need now, but later. A rest that the story does not need again leaves the picture.
  - `REVIEW.md`: the picture review asks if the focus blurs a thing that the viewer needs.
  - The warning `unlit-text` is for a text that is dark or blurred while the narrator says it.

- ab80f83: `--isolation sandbox` runs a command on a project that you do not trust. The code of the video gets only the current folder, the asset cache and a new temporary folder, one address, the memory of `limits.maxMemoryGigabytes` (4 GB when no file sets it) and 60 minutes. It gets no environment variable and starts no other program.

  `--cloud <origin>` gives the aula-cloud install of the voice files, in place of the `cloud` of `aula.json`.

- b32fa04: The last picture of a chapter fades out, in place of a jump to the next chapter. The fade takes the last 0.5 seconds of the silence at the end of the chapter, so the video does not get longer. The notice of the video stays. The last chapter of a video keeps its picture. The slides, the article and the stills of `aula preview` show the full picture.
- e2da1e0: The link of a published video comes from `aula.json`: each video has the field `linkId`, 22 random characters. On aula-cloud, `/<org>/v/<link id>` and `/<org>/embed/<link id>` open the published video with this `linkId`.

  - When `aula.json` has `cloud`, `aula check` requires the field. The fix has a new value to copy. A wrong form, and two videos with one `linkId`, are errors too.
  - The link stays the same when the `id`, the title or the folder of the video changes. A video with a new `linkId` has a new link, and the old link opens nothing. The page of a draft says when it changes a link.
  - In an organization, the first project with a build that passed owns its `linkId`s, also when nobody publishes it. A build with the `linkId` of another project of the organization fails, for example the first build of a copied project. Its error gives a new one for each video.
  - The table `link_ids` replaces `video_keys`: start aula-cloud with a new database.

- a4e2564: `aula` reads only the files that a command needs. Before, each command first read and converted all the files of the project, so `aula check <chapter>` took longer in a project with more chapters. The program is 22 MB smaller.

  - A CommonJS package is an error at its import, `module-error`: use a package that has ES modules.
  - `bundle-error` is now `module-error`. A command shows the first error of the files that load together.
  - With `aula check --video <id>`, the rules of the project check only the files that the themes and that video load. A check with no `--video` still checks all the files.

- 623e29f: New: `m.Loop(animation)` makes an object that plays an animation again and again while it is on the screen: a wheel that turns, dots that go along a pipe, a moon that goes around a planet. The object can be added, put in a group, moved, scaled, turned and faded, and its motion continues. The saved scene has one round of the motion as formulas, so the size of the scene does not depend on how long the loop shows. "Motion that repeats or follows" of `reference/chapters.md` has the examples and the errors.
- bf9c684: An updater gets its object and no `dt`: `addUpdater((object) => …)`. For a motion that repeats, use `m.Loop(animation)`. For a motion that ends, use an animation in `s.play`. A move can now read, change and fade each object that has an updater, so the error `real-clock-change` goes.

  These names go from `m`: `alwaysShift`, `alwaysRotate`, `turnAnimationIntoUpdater`, `cycleAnimation`, `AnimatedBoundary`, `TracedPath({ dissipatingTime })`, `StreamLines.startAnimation`, `StreamLines.endAnimation`, the nudge updaters of `VectorField`, `ChangeSpeed.addUpdater`, `ChangeSpeed({ affectsSpeedUpdaters })`, `getTimeBasedUpdaters`, `hasTimeBasedUpdater`, `s.addUpdater`, `s.removeUpdater`, `s.updateSelf`, `s.shouldUpdateMobjects` and the option `clock` of `addUpdater`. `update` and `updateMobjects` have no `dt` argument.

- fcbec19: `aula export` has no `--host-url`, `aula check` has no `--snapshot`, and the command `aula diff` is deleted. aula-cloud compares the versions of a video itself.
- 952af58: **Breaking change:** aula finds the files of a package by the rules of Node for ES modules, with the library `oxc_resolver`, and an import of JSON needs its type.

  ```ts
  import rates from "./rates.json" with { type: "json" };
  ```

  - A package can have wildcards in `exports` (`"./icons/*"`), private names (`#name`) and conditions in its own order.
  - These are errors, as in Node: a file that `exports` does not list, and an import in a package with no file extension. aula does not read the field `module` or the condition `browser`.
  - `with` on the import of a picture, a clip, a sound, a font or a module is an error. So is a name from JSON (`import { eur }`).
  - The error of an import says what to write. For example, it names `./road.ts` for `./road.js`, and it says that a path starts with `./`.
  - An ES module that has the word `require` or `module` loads.
  - The check of the types reads the same file of a package as the program.

- 80d0a77: The work on a video has five steps: the sources, the plan, the objects, the script and the storyboard, and the animation. The agent now draws the objects of the video before it writes the script: an SVG file for each icon, a function for each object in `assets.ts`, and one picture of all of them with `aula draw`. Before, it drew them at the start of the animation.

  "Asset" now means only an object of `assets.ts`. The method called the sources, the script, the storyboard and the animation "assets" too, and it now calls them steps. When a person rejects one object, the agent makes only that object again.

- d5ea2cb: The output of a command has one form, for one video and for many.

  - `aula check --json` prints one JSON object for the project. Each finding and each note has the id of its `video`. A finding of the project has no `video`.
  - The last count line of `aula check` gives the totals of the project, for one video too: `lessons: 1 video, 0 errors, 1 warning, 0 open moves, 0 notes`. A clean video has no line of its own.
  - `aula preview` always prints the count line.
  - The last line of `aula export` always names the voice of the file.
  - aula-cloud: the page of a run always shows the warnings in a group for each rule and video.
  - aula-cloud: in the tab **Videos**, the chapters of a video are closed until a person opens them. **Info** always names the videos of a voice.

- 47c9679: The voices of Phonon no longer run in the browser and in the `aula` program. aula speaks one voice for each language: `aula/george` (English), `aula/dora-pt` (Brazilian Portuguese) and `aula/dora-es` (Spanish).

  What an author loses:

  - `aula export` and `aula build --prebuilt` do not speak the 25 English `phonon/<speaker>` voices: they give the error `voice-not-live`. An aula-cloud install speaks them when its speech server has them.
  - The 12 Portuguese and 25 Spanish `phonon/<speaker>` voices are gone, with their CC BY-NC notice on the frames, in the pages and in the MP4 file.
  - `aula export --voice` and `bundle.voices` of `aula.json` are gone.

  What a viewer loses:

  - The player of a plain `aula build` has no choice of a narrator. It speaks with the voice of the language, also when the video names another one. A prebuilt player with two or more prebuilt voices keeps its **Narrator** row.

  The player needs no cross-origin isolation: a site has no service worker, its first visit loads one time, and it plays in a frame of another site.

- ad556fe: `aula check`, `timeline`, `preview`, `draw`, `build` and `export` run in one background process, which stays open for 10 minutes after the last command. So the next command does not start the engine again. All projects with the same version of aula share the process.

  - `aula daemon status` shows it, and `aula daemon stop` ends it.
  - `--isolation process` runs a command in a process of its own, which ends with it. Use it in the sandbox of an agent: when the background process cannot start, the command ends with an error that says so.

- 256cb8a: A paragraph can have its own pause: `paragraphPauseSeconds`, beside `sources`. It has the same name, limits and error as the setting of the theme, and that paragraph uses it in place of the value of the theme.

  ```ts
  paragraph`the bank owes more than it holds.`({
    sources: [REPORT],
    paragraphPauseSeconds: 5,
  });
  ```

- a1d586c: New command `aula player <folder>`: it writes the web player of this version of aula into a new or an empty folder, with no project. aula-cloud gets the player of each version with it. The player leaves the npm package `@beff/aula-cli`, with the field `aulaPlayer` of its `package.json`: the program has it.
- bd04db3: A plain `aula build` saves what each chapter draws, with the time of each word and cue, and the page paints from these files. No code of a video, no engine and no MathJax runs in the browser. The browser only speaks each sentence, to the length that the build measured, in one worker with one copy of the voice, and mixes the music.

  `aula build --prebuilt` is the same site with the final sound of each chapter in files.

  The player has no setting **Pauses**: the pauses are those of the theme.

- 412d28c: npm installs the `aula` program with `@beff/aula-cli`, in one optional package for each system: `@beff/aula-cli-linux-x64`, `@beff/aula-cli-linux-arm64` and `@beff/aula-cli-darwin-arm64`. No person downloads it, checks it or puts it on `PATH`. The `aula` command works with Node 22.15, or 24 or later. The GitHub release has only the notes.

  aula-cloud gets the program and the player of a version from npm, and checks the integrity of each one. It needs no access to github.com. The setting `sources.releases` goes away.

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

- 9465828: `aula check` and `aula timeline` say where an object outside the safe area is, and how far to move it. The warnings of the edges, of the notice band and of the caption band give the box of the object and the move that corrects it, in scene units:

  ```text
  229:13 warning[layout-frame]: out of the safe area: a Dot (x -1.59 to -1.37, y 3.74 to 3.96); move it 0.04 down
  ```

  An object that is too large for a move to correct has "make it smaller" in place of the move.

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

- dc80bcb: **Before:** `aula export` and `aula build --prebuilt` spoke only the voice of aula. For a video with a voice of aula-cloud, they gave an error with no way to get this voice on your computer.

  **Now:** they take `--speech-server <url>`, the URL of a server that speaks the other voices. Each sentence stays in the asset cache, so the server speaks it one time. Without the option, the error says to ask an admin of the install for a URL. No output has the path of the URL, which can be a secret.

  `aula export --narrator <voice>` takes a voice of the server too.

- 8403999: **Before:** a player of aula-cloud first loaded three JSON files: the data of its page (`page-<hash>.json`), the host data (`aula-host.json`) and the site list (`site-<hash>.json`).

  **Now:** aula-cloud writes all that the player needs into the page, in the element `aula-start`, so the first request of a player is for the times of its video.

  For aula-cloud: a database table changed. Start the servers with no data.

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

- 4c66eaa: `aula build`, `aula build-cloud` and `aula export` have no stages. Each sentence is spoken when the text of its video is there, before the checks end, and each chapter is saved when its speech is there. A build with an error still fails, and the sentences that it spoke stay in the asset cache. A build shows one line of progress: `checked 2/2 videos, spoke 30/41 sentences, saved 3/12 chapters`. `aula export` makes the MP4 file from the saved files of the video, as aula-cloud does, and checks the rules of the project too. `--isolation sandbox` stops a command after 60 minutes.
- 31398fb: `aula check` of the whole project, `aula build`, `aula build-cloud` and `aula export` keep the check of each chapter in the asset cache, in the folder `aula-check/`. A build and an export also keep the texts of the slides, in `aula-draw/`.

  **Before:** each of these commands ran the code of each chapter to read its text, to order its cues and to find its timeline, also when nothing changed.

  **Now:** the code of a chapter runs again only when its files, the files that it imports, the theme or the times of its sentences change. The warnings and the lines of `console.log` of a kept chapter show again. `aula check` of a chapter or with `--video` keeps nothing. The setting `cache.check` has the limits of the folder. In `aula-cloud.jsonc` it is required.

- d92524e: `aula build`, `aula build-cloud` and `aula export` keep the drawing of each chapter in the asset cache, in the folder `aula-draw/`.

  **Before:** each build ran the code of each chapter and drew it, also when nothing changed.

  **Now:** a build draws only the chapters that changed: their files, the files that they import, the theme, or the times of their sentences. The warnings and the lines of `console.log` of a kept chapter show again. The setting `cache.draw` has the limits of the folder. In `aula-cloud.jsonc` it is required.

- fe5bc8b: `aula build --prebuilt`, `aula build-cloud` and `aula export` keep the final sound of each chapter in the asset cache, in the folder `aula-mix/`.

  **Before:** each of these commands mixed the speech of each chapter with its music and encoded the sound, also when nothing changed.

  **Now:** they make the sound of a chapter again only when its speech, its times, its music or its place in the video changes. The setting `cache.mix` has the limits of the folder. In `aula-cloud.jsonc` it is required.

- fa6b535: Each command keeps how the voice says each text, and the predicted time of each sentence, in the folder `aula-check/` of the asset cache.

  **Before:** each command read all the texts again.

  **Now:** the voice reads only the texts that changed, and predicts the times of only the new sentences.

- c91b75e: The start value of `blur` in `s.camera.focus` is 0.5, from 0 to 1. A change of the focus takes 1.5 seconds when the play has no `runTime`. This is for `s.camera.autoFocus`, `s.camera.focus.animate` and `m.Restore(s.camera.focus)`.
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

- e4b22e8: `aula export` and `aula export-cloud` keep the video of each chapter and the sound of the file in the asset cache, in the folders `aula-render/` and `aula-sound/`.

  **Before:** each export drew and encoded all the chapters. When a video had a clip, it then encoded all the pictures a second time to lay the clip over them.

  **Now:** an export makes only the chapters that changed, with their clips in them, and the last step copies. The settings `cache.render` and `cache.sound` have the limits of the folders. In `aula-cloud.jsonc` they are required.

- fee12b2: aula removes old speech and old times from the asset cache.

  **Before:** each sentence that a command spoke stayed in the asset cache with no end, and its folders only became larger.

  **Now:** the background process, and the server of aula-cloud, clean the folders of the results every 10 minutes. The speech of a sentence goes when no command used it for 90 days, and its times go after 30 days. The speech takes 10 GB at most, and the times take 500 MB at most for each folder. The files that aula downloads stay.

- 125b7ac: The limits of the folders of the asset cache are settings, and the settings file of aula-cloud has no built-in values.

  **Before:** aula-cloud had fixed URLs for aula's CDN and for npm.

  **Now:** on a computer, a person can give other limits in `~/.config/aula/config.jsonc`. Without this file, the numbers of aula count. In aula-cloud, `cache`, `cdnUrl` and `npmRegistryUrl` are required in `aula-cloud.jsonc`: a server does not start without them.

- 7723538: The errors of a build are a list with fields. An error of the check in `build.json`, the record of `aula build-cloud`, has the same fields as a warning: the video, the chapter, the message, the fix and the rule. The two also have the file and its line.

  An error that a chapter throws has the number of the chapter in a field, and its message does not start with "video one, chapter 2:". The terminal shows its file and its line, as before.

  aula-cloud keeps this list with the build. In code mode, the pages of a build, a commit and a draft show each error alone, with a link to its file at that commit. An error of another step, for example `npm ci`, has the step and the end of its output. The log of a build has each error one time. For an agent, `list` gives the first 10 errors, and the new tool `errors` gives all of them with their fields, 50 at a time.

- 4167359: The error of a callback (an updater, a rate function, a path function) is thrown by the call that the chapter made, and always has a line. A chapter that catches it gets that error, and a later error is reported as itself. A function that returns a wrong value to the engine is an error with that value, and the code `js-callback-threw` does not exist.

  A full call stack gives the same output wherever the stack becomes full. When an error stops the check of a video, `aula check` prints the count line and the `next:` line, as for each other error, also for a project with one video.

- ca1a315: The code of a chapter runs at the same time as the check of its types. Before, it waited for the check. `aula check <chapter>` takes about 50 ms less. With a type error, the command shows only the type errors, and it prints and writes nothing that the code made. A type error takes about 40 ms more to show.
- 997979a: `aula build` draws each chapter one time for its check, and does not draw it again to find formulas. A video with many moving objects and no formula builds faster. An error in a thumbnail now stops a plain `aula build`, with its file and line. `drewFormula` and `VideoPart` are not in `@beff/aula` now.
- 6848c09: **Before:** `aula export` gave an error for a video whose narrator is a voice of aula-cloud. The only way to get an MP4 file was to change the video.

  **Now:** `aula export <file.mp4> --narrator aula/george` makes the file with the voice of aula, and prints the voice. The video does not change. Without the option, the error stays, and it names the option.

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

- 342b352: A video opens with its thumbnail and one large play button. A click at any place of the picture, Space and the play button of the bar start it. When the browser stops the sound (a page in the background, a phone call) or refuses a start with no click, the player shows the same button, and no pause icon.
- 2152f0c: The mixer of the music has a new layer, `Light`: while the camera has a light on a part of the picture, the music is 6 dB lower. It goes down in 4 seconds and comes back in 4 seconds. The narration does not change, and a chapter with no light has the same music as before.
- 4d95188: Four limits of aula-cloud are settings in `limits` of `aula-cloud.jsonc`: `speechRequestsAtOnce`, `downloadDays`, `maxProjectMediaMegabytes` and `maxFileMegabytes`. They are required: a server does not start without them.

  `speechRequestsAtOnce` is for the whole install, and the next sentence waits for its turn. A computer has the same setting for `--speech-server` in `~/.config/aula/config.jsonc`, with the built-in value 8.

- 0081648: **Before:** each page with a list of videos drew the thumbnails in the browser. The page had to load the engine first.

  **Now:** `aula build` saves the thumbnail of each video as a PNG file, and the lists show this file. The browser loads only the pictures near the view.

- 8250a6e: `aula build` no longer writes `<video>/aula-bundle-<hash>.json` for each video.
- 7f75dca: `aula export --resolution 2160` stops at once when aula can use less than 7 GB of memory. A computer that is sold with 8 GB has enough.

  **Before:** a 4K export with little memory started, and made one or two chapters at a time. It could take hours.

  **Now:** it is the error `not-enough-memory`, before any other work. The error says where the limit is set. With `--ignore-memory`, the export goes on. The built-in limit is 4 GB, so a 4K export needs a larger `limits.maxMemoryGigabytes` or this option.

- 011e1a8: The most memory of a process of aula is the setting `limits.maxMemoryGigabytes`.

  **Before:** each build of aula-cloud could use 4 GB, a fixed number. The commands had no such limit.

  **Now:** `limits.maxMemoryGigabytes` counts for all of them.

  - On a computer, it is in `~/.config/aula/config.jsonc`. Without it, the value is 4, for each command. With less memory, aula does less work at the same time. Only `--isolation sandbox` ends a command that uses more.
  - In aula-cloud, it is required in `aula-cloud.jsonc`. It is the most memory of one build and of one export.

- c74b9d4: The texts about the light and the camera are corrected after their first use in real videos.

  - `RULES.md`, Storyboards 9: the light and the active colour are for a part that stands still. The camera and the zoomed camera are for size, so their part can move. A light or a camera move goes back at the start of the next move, or stays to the end of the chapter.
  - `reference/chapters.md`: the example of `autoZoom` keeps a part of each shape above the captions. There is an example of the light on one line of an `m.Code`, and the text says exactly when `unlit-text` gives a warning.
  - `SKILL.md`: a request to make a finished video better starts with the picture review.

- 8b0a15f: The method has each fact in one document. The five steps and what each command is for are in `METHOD.md`, the fields of `aula.json` and the rules of `linkId` are in `reference/cli.md`, and the options of `aula export` are in `aula export --help`. The skill `aula-video` links to them.
- 57b865c: The `aula` program checks the types with the native TypeScript 7.1.2 (`tsc`), which is in the npm package of the program, and not with TypeScript 6 in V8. The check of one chapter takes some tenths of a second. It counts only the errors of the files that the command loads: a type error in one chapter does not stop `aula check` of another chapter.
- 16dffb6: The method says how one picture changes into the next inside a chapter. An object of both pictures moves or changes its form, and it does not fade out and come back. A new object comes out of an object on the screen. An object that leaves does so in about 1 second or less. The two reviews check this.
- 4500a09: The code of a video gets no clock and no random numbers.

  **Before:** `Date.now()`, `new Date()` and `Math.random()` worked in a video, so two builds of the same code could give different videos. Only the documents said not to use them.

  **Now:** each of these calls throws an error at its line, and the error says what to write in its place. The same is true for `Date()` and for an `Intl.DateTimeFormat` that formats no date. A date that you write works as before: `new Date("2026-01-31")`.

- 0779143: A video has no storyboard header. `aula timeline` starts with the title and then the chapters, and the JSON of `aula timeline --json` has no field `storyboard`.

  In the method, the step "Plan" writes the chapter files with their `metaphor`, and the list of the objects as comments of `asset-examples.ts`.

- 1726354: The method says three more things. When the old objects of a video are rejected and they are in the kit, the agent draws new ones. An example from another subject needs a source too. The API page says that an object that faded out comes back when its group moves, with the fix, and when `pathArc` turns an object.
- 5165f80: aula uses one file for each clip and each package:

  - Two folders for one package, for example two versions, are an error (`module-error`). Before, a clip of the second one played the file of the first one.
  - When the files of two clips change places, aula-cloud shows the chapter as changed.
  - A kit that is a link to a folder of the project is one module, also when a file imports it by its path. Before, it loaded two times.
  - `aula check` shows the type errors of a file that has an import without `with { type: "json" }` in a file next to it, and those of a file that only `import("./file.ts").Name` names.

- 6e1bd7c: aula finds and reads all the files of a project in one place, for the code, the types, the pictures and the hashes. A file is its real path: two imports of one file, also through a link, give one module.

  - **Breaking change:** `import()` in the code of a video or a package is the error `import-dynamic`. Write an `import` statement. `import("./file.ts").Name` in a type is correct.
  - A symbolic link that leaves the folder of `aula.json` is the error `import-outside` on a computer too, as in aula-cloud.
  - `aula check <chapter>` finds the type errors of the themes, the chapter and what they import.

- b843c62: The CLI and aula-cloud read `aula.json` with one function. The error `bad-aula-json` gives the name of the field, its line and column, and all the fields that the file can have. The error of an unknown field has no exact line.

  A build on an aula-cloud server loads the voices and the music from the address of that server, and not from the `cloud` of the commit. An old commit builds after a change of the host name of the server.

  The build of a project with no `package-lock.json` says to run `npm install` and commit the file.

- 18ebc8d: The code of a video has the time zone UTC and the language `en-US` on each computer: `new Date().getHours()` and `toLocaleString()` give the same text for each person. Before, they had those of the computer.
- b13b3dc: aula-cloud: organizations own the projects. Each URL of a project starts with the address of its organization.

  **Before:** `https://videos.example.com/projects/finance`, `/v/<key>` and `/git/finance.git`. Everyone who signed in to the install saw each project.

  **Now:** `https://videos.example.com/acme/projects/finance`, `/acme/v/<link id>` and `/acme/git/finance.git`. A person sees only the private projects of the organizations of which they are a member. The URL of the MCP server is the same, `/mcp`, and each tool takes the address with the organization: `acme/finance`.

  - The page `/` shows **Your organizations**. An admin can rename an organization, and each old address continues to work.
  - Three new settings: `seedOrg` (an organization that the server makes, with its admin), `autoJoinOrg` (the organization that each person joins) and `canCreateOrgs` (whether people can make organizations). `seedOrg.adminEmail` takes the place of the environment variable `FORCED_ADMIN_EMAIL`.
  - An admin is an admin of one organization.
  - This release needs a start with no data.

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

- 18e4fe9: aula-cloud: the server sends lines to git after a push, so the output of `git push` gives the numbers of the build and of the run that started, the next step of the agent (call `run`), and the link of the draft page for the person. Before, the output had only the lines of git, and the agent had to call `list` to find the build and the page. The instructions of the MCP server and the tool `remote` say it too. A refused push has the same message as before. A warning of a build does not stop a review or a publish, so the texts for the agent give it as advice: read the warnings, and correct those that are right.
- 937b22c: The method says where the drawing of a thing that comes back in a video goes: a function in `assets.ts`, in the folder of the video. The agent draws all of these things in one picture with `aula draw` before it draws a chapter, and keeps the code of the picture in `asset-examples.ts`. A chapter that needs another form of a thing adds an option to its function, and does not draw the thing again. The reviewer looks at this picture first.
- 08428fd: `@beff/aula` no longer exports the list of the voices and of the music of aula: `catalogVoice`, `catalogLanguage`, and the types `NarrationCatalog`, `LanguageInfo`, `LanguageFiles`, `Voice`, `Gender`, `MusicTrack`, `MusicInstrument`, `BedMix` and `BedDucks`. A video could not get the list that these functions read.

  A command that needs a voice which the speech server does not have gives one error.

  **Before:** `aula export` gave `wrong-argument`, and `aula build --prebuilt` gave `voice-not-on-cloud`, which said that aula-cloud does not make the voice.

  **Now:** each of them, and `aula build-cloud`, gives `voice-not-on-server`. It names the video and the voice, and gives the list of the voices.

  When a file of a voice does not download, the error always says to check the network.

- c6d5500: After a correction, the agent draws the chapter into a new folder and compares it with the old one with `diff`. It opens all still sheets, and only the motion sheets that changed. Before, the reviewer opened all sheets of the chapter again.
- c206c3f: A new page of the reference, `reference/runtime.md`, gives what the code of a video can use, and why: the names of the language, what an import finds, `console`, what is not there and what to use in its place, and the limits.
- ba1425c: With `--isolation sandbox`, the code in the sandbox reads the asset cache. Only aula itself writes it. The asset cache and the current folder must be separate folders.
- 77daa82: `aula build --help` and `METHOD.md` now show a site on the computer with `npx -y serve --listen 8000 <folder>`, not with Python's server. Python's server does not answer range requests, so the page of an `aula build --prebuilt` site stopped with an error there. The new command works for each site of `aula build`.
- ea20b00: `aula preview` puts the pictures of the movement of a chapter together in large images, up to 16 pictures in one image. Each picture in such an image is now 480 × 270 pixels, not 854 × 480. A full image is 1920 × 1080 pixels, not 3416 × 1920: Claude sees it at full size, and it costs an agent fewer tokens. The images of the stills and the files with one picture do not change.
- 7a264ba: A chapter whose code runs for 60 s ends its command with an error. Before, a loop with no end ran until a person stopped the command.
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
- 05bc701: aula-cloud: the server is now two programs with two Docker images. `ghcr.io/lucasavila00/aula-cloud-bff` has the web app, the videos, MCP and the sign-in: it needs no volume, and an install can run more than one copy. `ghcr.io/lucasavila00/aula-cloud-git-build` has the git repositories and the builds, with the two volumes. The image `aula-cloud` ends. The two programs read one settings file, `aula-cloud.jsonc` ([the install page](https://github.com/lucasavila00/aula/blob/main/docs/cloud/install.md)). The videos and the lists work while the git + build server is stopped, and what needs git says "Try again after 30 seconds." The two servers compare a hash of the types of their calls, not their versions: two releases with the same calls work together, so a deploy can replace the servers one at a time. The database tables changed: start the servers with no data.
- e530bdc: `aula check <chapter>` checks the types of that chapter and of what it imports. Before, TypeScript read each file of the project for one chapter, so the check took longer in a project with more chapters. Now the time of the type check does not depend on the number of chapters, and it grows only a little with the number of videos.

  - A type error in another video does not stop the check of a chapter, or a command with `--video`. `aula check` with no chapter and no `--video` finds each type error.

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

- de5c974: **Before:** the method had one paragraph on the MP4 file. It did not say which way to use for a video on aula-cloud, or for 4K.

  **Now:** the method has the part "Share", with one table: the MCP tool `export` for a video on aula-cloud up to 1080p, and `aula export` for a larger file or for a video that is not on aula-cloud. It says who can make the narration URL that a cloud voice needs. The texts of the MCP server and the page "Share" of the website say the same, and "Install aula-cloud with Docker" says what a computer needs for a 4K file.

- d6161e3: A word with a sign that no rule reads is said with its numbers and its letters only, and it no longer changes the word after it. `__init__` is "init", and `foo=bar` is "foo bar". The note of `aula check` shows these words, or says that the voice says nothing for the word. A word with a reading (`pronounce` or the lexicon) no longer gives its signs to the voice. A word in square brackets goes to an `aula` voice in round brackets, and an accent alone (`d´água`) is an apostrophe.

## 0.53.1

### Patch Changes

- 1f61479: `mix.json` of `aula mix` is a record for the host. For each video it has `files` (the name of each file), `starts` (the start of each chapter and sentence by each prebuilt voice, in seconds) and `player` (what the player of this build reads). aula-cloud keeps `player` and gives it back in `aula-host.json`, and it does not read the times, the scenes or the sounds of a video.
- 2a65071: The predicted times of the sentences are in the folder `aula-times/<version>/` of the asset cache, not in `aula-times/`. Each version of aula reads only its own times, so two projects on one computer can have two versions of aula.

## 0.53.0

### Minor Changes

- fb7fdb4: `aula build --prebuilt` and the new command `aula mix <speech> <out>` mix the final sound of each chapter, the voice and the music, for each prebuilt voice. The site has these sounds in `aula-mix/`, and no speech of a single sentence and no stem of the music.

  A page with prebuilt voices plays only these sounds. The speed changes the voice and the music together, with the same pitch. The page has no settings of the pauses and of the music.

- 76eedfd: The voices whose speech is made before a person watches are now called the prebuilt voices of a video. The names in the code follow:

  - The theme field `theme.narration.preNarrators` is now `theme.narration.prebuiltVoices`.
  - The error `narrator-not-pre-narrated` is now `narrator-not-prebuilt`, and `voice-not-prepared` is now `voice-not-on-cloud`.
  - In the catalogue, the field `prepare` of a voice is now `cloud`, and its type `Prepare` is now `CloudSpeech`.
  - In the metadata of `aula build` and in the host data, `preNarrators` is now `prebuiltVoices`. In the host data, `narration` is now `prebuilt`.

- e2fca42: `aula check` records the scene of each chapter and measures it after gzip. A scene of more than 1 MB is the error `limit-scene`.

  The new rule `heavy-object` of the method warns before that, when the objects that one line shows take more than 250 KB of the scene. Both say what takes the most bytes, and how to fix it.

  A rule can read the size: `TimedChapter` has `scene`.

- fbce6de: `aula check` gives the new note `unread` for a word with a digit or a sign that no rule of aula reads (`Ca2+`, `24/7`, `555-1234`). The note has what the voice says now and the line that fixes it: write the words, or `pronounce("Ca2+", { say: "…" })`.

  The step that writes numbers and signs as words has more rules, in English, Portuguese and Spanish. A rule reads a form only when the form has one reading:

  | Written                               | Said                                                           |
  | ------------------------------------- | -------------------------------------------------------------- |
  | `12x`, `~5ms`, `30+`                  | "twelve times", "about five milliseconds", "thirty plus"       |
  | `10-20%`, `1939-45`                   | "ten to twenty percent", "nineteen thirty nine to forty five"  |
  | `$5M`, `$20/month`                    | "five million dollars", "twenty dollars per month"             |
  | `3.6 m/s`, `60 fps`                   | "three point six metres per second", "sixty frames per second" |
  | `1h30m`, `9am`                        | "one hour and thirty minutes", "nine AM"                       |
  | `v1.4.2`, `3.10`                      | "v one point four point two", "three point one zero"           |
  | `index.d.ts`, `https://example.com`   | "index dot D dot T S", "example dot com"                       |
  | `C++`, `--watch`, `TCP/IP`            | "C plus plus", "dash dash watch", "TCP IP"                     |
  | `e.g.`, `Dr. Lee`, `No. 5`, `Part II` | "for example", "Doctor Lee", "number five", "Part two"         |

  `n!` and fractions other than halves, thirds and quarters have no rule now: `aula check` gives the note `unread` for them.

### Patch Changes

- 76eedfd: `aula build <out> --prebuilt` speaks the videos during the build and puts the speech in the site, at `aula-speech/<hash>`. The page then plays it: the browser makes no speech and downloads no voice. The voices are those of `theme.narration.prebuiltVoices`, and the asset cache keeps the speech for the next build and for `aula export`.

  A prebuilt player offers only the prebuilt voices of the video, on such a site and on aula-cloud. Before, a video with two or more prebuilt voices on aula-cloud also had the live voices of the page.

- f27ee9a: The manifest of a video bundle (`aula-bundle-<hash>.json`) has no `format`: the player reads only a bundle of its own version of aula, which `aula` gives. The player keeps the picked voice as `{ "narrator": "phonon/hugh" }` in `aula.narrator`. A file of the update notice that does not parse makes the CLI ask npm again.
- 41d8ecf: The files of the models that make the phonemes have int8 weights in place of fp16, for English, Portuguese and Spanish (aula-voice v0.0.5-aula-nn-g2p-en, v0.0.3-aula-nn-g2p-pt-br and v0.0.3-aula-nn-g2p-es-419). Each file is about 3 MB, not 6 MB. The training of the models is the same. The phonemes of a rare word can differ, and stored speech stays. The first run of each language downloads its new model file.
- ebd46b7: The player loads MathJax (1.7 MB) only for a video or a thumbnail that draws a formula. `aula build` draws each chapter and thumbnail to find the formulas, and writes the result in the manifest of the video (`formulas` of `aula-bundle-<hash>.json`).
- 4fac3ef: A site of `aula build --prebuilt` has no code and no model that makes speech in the browser: no Phonon program, no weight file, no G2P, no music stem and no `isolation-<hash>.js`, also with `--copy-cdn`. Its pages need no cross-origin isolation, so they load one time on a host with no special headers. On aula-cloud, the full player asks for none of these files, and the app sends no `Cross-Origin-Opener-Policy` and no `Cross-Origin-Embedder-Policy`.

  The npm package does not have the files that make speech in the browser. The metadata file of `aula build` and `aula-host.json` have no `cdn`, and a build of aula-cloud has no step "hosted files".

- bbaaf6e: `RULES.md` says that the engine puts a pause between two sentences, and a longer one after each paragraph.
- 38fa629: `aula build --prebuilt` and `aula mix` save the scene of each chapter, with its pictures, next to its final sound in `aula-mix/`. The page of a prebuilt video paints these scenes. It loads no engine, no MathJax and no code of the video, on a site and on aula-cloud, and a prebuilt site has no such code. So the page shows its first picture after about 1.1 MB and not 5.5 MB.
- 45385cc: The bundle of a video has its narration script (`<video>/script-<hash>.json`), and the player reads it. It does not make the script again from the chapters, so it downloads the G2P (about 6 MB) only when a voice first speaks in the browser. A prebuilt page never downloads it.

  A prebuilt site has a file with the times of each video by each prebuilt voice, in `aula-speech/`. The player has the real length of the video before any audio loads.

- 6dcfae8: A page with prebuilt voices asks for the final sound of a chapter in chunks of 10 seconds, and does not wait for the full chapter. It plays when the first 2 seconds are there. A seek asks for the sound at the new place first.

  The web host of a site of `aula build --prebuilt` must answer range requests (`206`).

- 06cd70c: The reference says that a voice keeps its id when its model changes.

## 0.52.1

### Patch Changes

- a4f3dc9: `aula build` writes the cache number of each voice in the site list. Without it, each page of the player stopped with "the site list does not match this page". The site list now gets each field of a voice from the one definition of a voice, so it cannot miss a new field.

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

- 5140403: The docs of the method tell the agent to prefer one SVG file, shown with `m.Image`, for an icon such as a person, a phone or a building (the new rule Pictures 14). Shapes of `m` are for an object whose parts move or change colour on their own, or show a quantity. The API reference has an example.
- cc1f3ae: `aula timeline` ends with the length of the video, with its title card: `Length: 4 min 52 s (title card 5 s)`. The line of each chapter gives its start in the video. `--json` has the same values. To find the length, you do not need an export. The length is on the predicted clock, so the file of the real voice can differ by about 1 %.

### Patch Changes

- 2ee95e2: aula-cloud: the new MCP tool `warnings` gives all the warnings of a build as typed JSON, one page of 50 at a time, with the number for each video and rule and the filters `video` and `rule`. `list` and `retry` give only the number of the warnings. The page of a build shows its warnings in pages of 10, and the box of its errors has a maximum height.
- 58a313e: A sentence with more than 250 phonemes is the error `sentence-too-long` of `aula check`, at the line of its `say`. Before, aula cut the sentence into two parts with no message, and the intonation could change in the middle. Write the sentence as two sentences. `aula tokens` also does not cut a text: it gives the whole text in one batch.
- 1656f33: The music of every video is 2 dB quieter: it is 28 LU under the voice while the narrator speaks (it was 26), and about 18 LU under it in a long pause. The voice does not change. A level that a person set in **Music** of the player settings stays the same.
- 6c66a7f: The narration reads these texts correctly, with each voice:

  - A word before "!" or "…" keeps its lexicon entry, its number and its unit: "3.5 GB!" is "three point five gigabytes!". "n!" is "n factorial".
  - A number ends its sentence, also before a small letter: "… at 9.5%. npm holds …" is two sentences, with a pause.

  The errors `lexicon-symbols` and `pronounce-symbols` now find a part of an English symbol, for example an `a` that is not in `aɪ` or `aʊ`. Write the phonemes as `aula tokens` shows them. A key of the lexicon cannot end with "!" or "…": write the key with no mark.

  `aula tokens --video <id> <chapter>` gives the phonemes of each `say` of a chapter, with each `pronounce` and the video lexicon.

- da03101: This removes the **Next** button at the end of a video and the **Next playlist** button on the page of a playlist. A person chooses the next video in a list: on the home page or on the page of a playlist. The page of a video has a link to the page of its playlist.
- bb8fd38: The player hides the **Narrator** setting in aula-cloud when a video has only one narrator. The video always plays with that narrator, also when the viewer picked another voice on an earlier video. The button "Use George" shows only if George is one of the voices of the video. To give the viewer a choice, add a second narrator to `preNarrators`.
- 1a2c793: The player keeps the open slide, the Markdown view and the chapter of the article in the page, not in the fragment of the URL. The URL has only the path of the page. **Markdown** is a button of the view switch. A load of the slides opens the first slide, and a link cannot open one slide or one chapter.
- 53c8fa1: The stored speech is now one sentence with no pause in it, and its name is a hash of the voice, the cache number of the voice, the language and the text of the sentence. The engine adds the pauses when it puts the sentences of a cue together. So a change of a pause, of one other sentence, of the order of the chapters or of the version of aula makes no speech again: not in aula-cloud (`aula-speech/<hash>`), not in the player, and not in `aula export`, which now keeps its speech in the `aula-speech/` folder of the asset cache.

  The metadata of `aula build` has the sentences of each cue, the narration language and the cache number of each pre-narrator, and the host data has `speechFolder`. `@beff/aula` no longer exports the type `VoicePins`.

## 0.51.0

### Minor Changes

- d3298e2: A voice has one id, no matter who speaks it: `aula/george` and `phonon/zoey` are the same names in a browser, in `aula export` and on aula-cloud. A video with no `theme.narration` builds on aula-cloud, with the voice of aula. The Narrator dialog of a video on aula-cloud shows each voice one time.

  `aula check` gives `voice-not-prepared` when `aula.json` sets `cloud` and a pre-narrator is not a voice that aula-cloud prepares. In the catalogue, a voice has `family` and `prepare`, and the types are `Family` and `FamilyPhonemes`.

## 0.50.0

### Minor Changes

- 9e1b83a: English narration reads its text with aula-voice's own neural G2P, in place of misaki. The first English run downloads its model file (about 5.8 MB). The phonemes of a reading (`pronounce`, the video lexicon) use the symbols that `aula tokens` shows now: `eɪ`, `aɪ`, `əʊ`, `aʊ`, `ɔɪ`, `æ` and `ə` in place of `A`, `I`, `Q`, `W`, `Y`, `a` and `ᵊ`. A reading with another symbol is an error. Greek letters and more symbols of mathematics are said as words by every English voice. `aula check` gives the note `unknown` for a word that the G2P does not know, and the new note `unsure` for a word whose phonemes the G2P is not sure of. Each note has the phonemes of the word. The error `limit-narration-text` is gone. The type `NarrationCatalog` has `textModels`, the files of the G2P.

### Patch Changes

- 18d1fba: A new repository of `aula install` works as the method says. `aula install` writes a `package.json` with `"type": "module"`, so that `tsc --noEmit` has no error on a lazy chapter or thumbnail, and a `.gitignore` with `node_modules/`. It does not change a file that is there. `aula install --repository <folder>` makes a folder that is not there. The documents run each command as `npx aula <command>`, and "Where to look" of METHOD.md gives a command that finds each signature of the API.

## 0.49.1

## 0.49.0

### Minor Changes

- 6371be0: The captions break their lines with a list of small words for each language, in English, Portuguese and Spanish. A Portuguese or Spanish video no longer downloads a tagger of 6.4 MB, and `aula build --copy-cdn` no longer copies one. Some lines break at another word than before.

  The type `NarrationCatalog` has no `taggers`, and the type `LanguageFiles` is removed.

- f4895d0: The command `aula dev` is removed. To show a video on a computer, the agent builds the site and serves it with a static file server:

  ```sh
  npx aula build ../dist
  python3 -m http.server --directory ../dist
  ```

  The agent gives the person the link. After an edit, the agent runs `aula build` again and tells the person to reload the page.

- f4895d0: METHOD.md says how to get the native program of an aula version. The page on kits says how to check a kit with `tsc`, `aula check` and stills: it has no tests with Vitest.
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

- 88a5a59: The metadata file of `aula build --json-metadata` has the warnings of `aula check`, each with its video, its chapter, its fix and the name of its rule. aula-cloud gives them to the agent in `list`, and shows them on the page of the build. In a repository with `"warningsAreErrors": true`, the file now has each warning as an error.
- 2ec0c56: `cloud-aula/george` is a cloud voice: the voice `aula/george`, which aula-cloud narrates in the build. `aula narrate` speaks it itself, and asks no speech server.
- 2d797f5: The error text and the reference about `preNarrators` name `cloud-phonon/zoey`, a cloud voice that aula-cloud offers.
- 4c25587: The URL of a video has no time: the player does not read or write `?t=<seconds>`. When a page loads again for a new version of the site, its video starts from its start.

## 0.48.0

### Patch Changes

- a08de85: The reference of a site names the pages as the player does: the page of all videos, and the link from a video to the page of its series.

## 0.47.0

### Minor Changes

- 4903b7f: `aula dev` starts a local server that plays the videos of the repository in the browser. When a file changes, the page shows the change. `aula build <out>` writes the site: the videos as plain files for any static host.

  The commands `aula web` and `aula site` are gone: use `aula dev` and `aula build`, with the same options.

- e707b79: The English aula voice is now `aula/george`, a British male voice (aula-voice v0.0.1-george, taught by Ming-3.0-tts, MIT). It is the default voice of `en`. `aula/emma` is removed: change `aula/emma` to `aula/george` in your themes. The weight files of the three aula voices are new (20.3 MB each): aula downloads them again one time.
- 28b8298: The music is easier to hear, and it is at the same distance under each voice. aula measures the loudness of the narration, and puts the music 26 LU under it while the narrator speaks, and about 16 LU under it in a long pause. In the player's Music panel, "Level (dB)" is now "Under the voice (LU)". The player ignores a music mix that it kept before this version: set it again.

### Patch Changes

- 2cb7a1b: The name of each file of aula's CDN has a hash of its content: `<name>-<hash>.<ext>`, for example `aula-voice-<hash>.avw`. The files below `aula-cdn/` of a site have the same names. aula checks the full SHA-256 of each download.
- 595c392: The name of each script of the player has a hash of its content (`aula-npm/assets/index-<hash>.js`), and the folder of the build is gone. A host can keep each file with a hash in its name for one year, and asks again only for the pages and `llms.txt`. `aula dev` and aula-cloud send these headers.
- fa1e58a: `aula export` has the option `--host-url <url>`, for a host of aula-cloud. The host gives the finished audio of a cloud voice, and keeps the video of each chapter. The command draws only the chapters that the host does not have.
- 9185645: The narrators of a video are in its source (`theme.narration`) and the voices of the install. To change them, edit `theme.narration` and push. The watch page has no narrator panel, the MCP tool `narrators` is removed, and a pipeline no longer changes the narrators of a built commit. The viewer picks any pre-narrator in the voice menu of the player.
- 9543cea: The names of more files of a site have a hash of their content: the player lite (`aula-npm/lite-<hash>.html`), the license texts (`aula-npm/third-party-licenses-<hash>.md` and each file in `aula-npm/third-party-licenses/`) and the service worker (`isolation-<hash>.js`). New content has a new name. A browser that has the service worker of an earlier build gets the new one when no page of the site is open.
- 179a38e: In a site of `aula build`, the site list and each file of a video bundle (the manifest, the code, the source maps and the media files) have the hash of their content in their names. Only the pages and `llms.txt` have fixed names. A host can keep all the other files for a long time. The code of a video still names a media file by its path in the repository.
- 3daaacf: An open page of a site of `aula build` takes a new version of the site by itself. When a person opens another page, or a file is missing, the player compares its version with the server, and the browser loads the page in full if they are different. The video, the view and the time stay. A file that is missing in the same version shows its URL on the error screen. A link with `?t=<seconds>` also starts at its time when the video is not built yet.

## 0.46.0

### Patch Changes

- 1f1e3b1: aula-cloud builds only a repository whose `aula.json` sets `cloud`: the step `site` refuses another with `aula.json has no cloud: set "cloud": "<APP_URL>"`. A cloud build pre-narrates only cloud voices. A local voice (`aula/…`, `phonon/…`) narrates live in the full player, so its cues are work and storage for nothing. When `aula.json` sets `cloud`, `aula check` and `aula site` refuse a local voice in `preNarrators` with `cloud-local-pre-narrator`. The narration step of aula-cloud and the MCP tool `narrators` refuse it too, before any narration. The web app offers only cloud voices as narrators. The examples and the error hints name only cloud voices.

## 0.45.0

### Minor Changes

- 020624f: aula-cloud stores and serves each file of a site by the first folder of its path. The player in `aula-npm/` is public at `/aula-npm/<id>/` and at `aula-npm/` of each site. aula's CDN files are public at `/aula-cdn/<key>` on the app and the media origin. Every other path is behind sign-in. In R2, the player is at `npm/blobs/<sha256>` and `npm/<id>.json`, and a CDN file at `cdn/<key>`.

  The metadata file of `aula site --json-metadata` (contract 1) names the player as `npm` (`id` and `lite`) and the CDN files as `cdn`. The host data `aula-host.json` names the base URL of the CDN files as `cdn`. A build sends `aula-npm/` only when the install does not have the player `npm.id`, and the Worker refuses a player whose files do not have that id. With `cloud` in `aula.json`, the CLI and the pages load the CDN files from `<cloud>/aula-cdn/<key>`.

- 3c2425f: Set the initial narrator with `theme.narration.narrator`. List the voices a host prepares in `theme.narration.preNarrators`. The list defaults to the initial narrator alone. `aula check` reports `narrator-not-pre-narrated` if the list omits the initial narrator.
- 6503725: A CDN file now has one URL shape: `<origin>/aula-cdn/<key>`. The origin is aula's host, or the `cloud` of `aula.json`. This is a breaking change: old URLs of aula's host at `/<key>` are not used. The old files stay in R2 and in the manifest, and nothing reads them.
- 518e8b4: Build sites without audio. Use aula narrate to make missing cues and choose the initial narrator and pre-narrators for each hosted video. The full player also offers live voices.
- c546cdf: `aula build` is removed. `aula site <out>` is the only command that makes a site.

  `aula site` takes optional cloud arguments. Each is independent of the others. `--narration <url>` narrates with the voice of that aula-cloud install. `--json-metadata <file>` writes the metadata file of contract 1, with the snapshot. A check error is then not a failed command. `--thumbnails <folder>` writes a PNG of each video into `<folder>/<id>.png`, and the metadata file names each path.

  A plain `aula site` works as before. It draws no picture.

  The cloud build runs `npm ci` and one `aula site` command:

  ```sh
  aula site dist --narration http://narration --json-metadata aula-build.json --thumbnails /tmp/aula-thumbnails
  ```

  The Worker reads each thumbnail from the metadata file. It stores each PNG at the same R2 key as before.

- 115d26b: Contract 1 makes `thumbnail`, `times.narration` and `narration` required. A field with no value is `null`. It is never absent.

  `aula site --json-metadata` writes each of the three fields. Without `--thumbnails`, `thumbnail` is `null`. Without `--narration`, `times.narration` and `narration` are `null`.

- 29f6f70: `aula site <out>` writes each kind of file into its own folder. The player goes into `aula-npm/`. CDN copies go into `aula-cdn/<key>` only with `--copy-cdn`. User content stays in every other path.

  `aula web` serves the CDN files at `aula-cdn/<key>`. With `--json-metadata`, `player.files` lists the `aula-npm/` paths.

### Patch Changes

- 43883c7: Remove `reference/build.md`. The contract between aula and aula-cloud is now `docs/contracts/build-play.md` in the aula repository.
- 64cd073: Select cloud voices for builds in `aula-cloud.jsonc`. When `aula.json` sets `cloud`, choose an enabled cloud voice as the initial narrator and include it in the prepared voices. Both players use the saved audio.
- fc975e3: The method docs keep only what the agent that makes a video uses.

  `reference/cli.md` no longer documents `--snapshot` or `aula diff`. aula-cloud uses those.

  `reference/cli.md` and `reference/site.md` no longer document `--narration`, `--json-metadata` and `--thumbnails`. A host uses those options.

  `reference/site.md` no longer gives the kind of each site file, the CDN URL rule, or the fields of `aula-bundle.json`. A host uses those facts.

  `METHOD.md` no longer names the source files of a checkout of aula.

## 0.44.0

### Patch Changes

- 7ac9095: Each aula voice now has a speaker name, and each language has a default voice. The aula voice ids are now `aula/emma` (en), `aula/dora-pt` (pt-BR) and `aula/dora-es` (es); the old shared aula voice id is gone. A video without a recommended narrator, and a viewer without a kept narrator setting, get the default voice of the language. A video that recommends the retired shared aula voice id is `voice-unknown`; a player ignores a kept setting for it and uses the recommended voice. A voice id never changes its weights: a new model is a new voice, and a retired id is ignored in the player.

## 0.43.2

## 0.43.1

## 0.43.0

### Patch Changes

- 9378e69: aula-cloud refuses an aula that is older than the first release that writes contract 1 (0.43.0), and the one-line refusal names that release: `aula <version> has no aula build: use aula 0.43.0 or later`. CI builds a video with the first and the last release of each contract from npm.

## 0.42.0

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

### Patch Changes

- afb5bc1: The `aula tokens` examples in `reference/` use `npx aula tokens --video <id>`: they name no fixture of the aula repository and show the required video argument.

## 0.36.3

## 0.36.2

## 0.36.1

## 0.36.0

### Minor Changes

- 7527f7e: `aula.json` takes an optional `cloud` field, the URL of an aula-cloud install: `"cloud": "https://videos.example.com"`. With it, the CLI downloads the hosted files (the voice weights, the taggers) from `<cloud>/<sha256>/<name>`, not from `aula.lucasavila.com`, with the same SHA-256 check and cache, and the pages of `aula site` load them from there. The aula-cloud Worker serves the hosted files of R2 at `/<sha256>/<name>` on the app's origin (404 when R2 does not have one), and its build Container gets them from the app too. `hosted` of `aula-player.json` lists every hosted file of each language (aula-voice, the tagger, the voices and the music stems), so `aula-cloud deploy` copies all of them into R2, in one bulk put. The `remote` tool tells Claude to set `cloud` in `aula.json`. So behind a firewall, only the domain of the install must be allowed.
- 28b6e6d: Breaking: the folder with an `aula.json` is a repository. `VideoInputs.rootTheme` is now `repositoryTheme`, and each `aula` command takes `--repository <folder>` in place of `--root <folder>`. The documentation of the method, the help text of the CLI and the text of aula-cloud use the word "repository".

### Patch Changes

- 89c780e: Short command output: each finding prints on one line with its place and code, each fix once below the first finding that has it, and a note is a finding with the severity `note`. A clean video prints no line in a repository check, and a clean pass is one line. A video prints at most 5 lines of each code, then one line that names `--json` for the rest. Progress prints as one line that replaces itself only when stderr is a terminal. The pool, download, done and summary lines are gone. `preview` prints one line per chapter folder, `export` prints one result line with the duration and music, a video of one chapter prints no `Pace of the video` line, and a run that is not clean ends with one `next:` line.

## 0.35.0

### Minor Changes

- fab30de: Every number of a layout rule of the method is now an option with a default in its definition. `layout-arrow` takes `{ margin: 0.02, seenOpacity: 0.2 }`, and each other layout rule that reads what is on screen takes `seenOpacity: 0.2` (`layout-brief`, `layout-tiny`, `layout-glyph`, `layout-frame`, `notice-overlap`, `caption-overlap`, `layout-overlap`, `layout-shape` and `layout-contrast`). A theme part changes an option with the `rules` field, for example `{ rules: { "layout-arrow": ["warn", { margin: 0.05 }] } }`.
- 4728196: A rule gives a `summary`: one sentence on what it finds. `reference/kits.md` of `@beff/aula-method` has one generated table of the rules of the method, their default severity, their options and their values for each language, and `pnpm check:static` checks that it is current. The method docs give a rule id and link to that table; no other file copies a rule default or lists the rules. A rule that a project writes gives `summary` too.
- 755543f: The style rules of `aula check` are one theme field, `rules`: a record from the rule id to a rule or its setting (`"off"`, `"warn"`, `"error"` or `[severity, options]`). The old list field is removed. `m.mergeTheme` applies the parts in order for each id: a later rule replaces the rule and its settings, and a later setting changes the severity and lays its options over the options before them and the defaults of the rule. A video, a series or a kit can turn a rule off or change a limit with its theme part: `theme: { rules: { "slow-move": "off" } }`. `Rule` has no `id` field (the key in `rules` is its id), and `Rule.severity` is `"off"`, `"warn"` or `"error"`. A part with an unknown rule id (with the nearest id), a wrong severity, an unknown option or an option of the wrong type is an error.
  `@beff/aula-method` exports the value `method`, a `ThemePart` with only the rules of the method. The old `method` function, its config types and the `rules` export are removed; each rule stays exported by name. The 26 style values that the old function copied from `m.theme` are removed: `m.theme` holds the look, its default narrator and pauses, and the theme narrator field only recommends a voice. `ThemePart["rules"]` types the ids and options of the rules that a package adds to `RuleOptions` by declaration merging, so a wrong id or option is a type error.
- 1c98057: Remove the `text-brief` rule. It measured each value of a number that counts as a new text, so a counter could never pass. `layout-brief` still finds a text that leaves in the move that shows it, and now quotes the last value of a number that counts. The timed moves of a chapter have no `texts` any more, and `TimedText` is gone.
- 2466f21: A rule can give options for each narration language with `Rule.languages`: the language of the repository's `aula.json` selects them. The `fast-chapter` rule of the method uses 165 words a minute and `long-paragraph` uses 40 words for pt-BR and es, so a pt-BR or es repository needs no copy of these limits in its `theme.ts`. An option given in the rules of the theme wins in every language.
- 1939c8a: Each video of a site is a bundle folder that plays from any URL. `aula site` and `aula web` write `site-<build>.json` (the list of the videos) and, for each video, `<video>/aula-bundle.json` (the manifest, with the SHA-256 of each file), `<video>/code/` and `<video>/media/`. The repository-wide `bundle-<build>.json`, `code/` and `media/` are gone. The player reads the manifest and refuses another format or another version of aula.

### Patch Changes

- c31d8e6: `aula check` checks the recommended narrator of each video against the catalog and the language of the repository: a recommendation is `voice-unknown` or `voice-language` at the `AulaVideo` call when it is not a voice or does not speak the language. `aula check` reports both with no voice loaded, and a voice given with `--voice` is still checked at load. The cue task that times the sound of a cue is named `soundTime`; only the narrators use it, and `aula check` times with the predicted clock.
- eae8d30: `@beff/aula` owns the module global of the open run and no longer exports it. Other packages get the engine from the capability bag: async code calls `await getEngineMemoized(capabilities)`, and sync code calls `getEngine(capabilities)`. `getEngine(capabilities)` fails before the entry awaits the load, with a hint to await `getEngineMemoized`. The public engine accessor export of `@beff/aula` is removed. The text functions of `aula-engine` take the capability bag first, and `nodeEngine()` gives a bag with the engine loaded.
- 1dbb1c0: The reference docs give each engine limit in one place. `reference/narration.md` gives the sentence limit of 22 spoken words for every voice and no estimate rate. The fixed pauses and margins leave the docs. `METHOD.md`, `reference/narration.md` and `reference/chapters.md` link to `reference/cli.md` for the predicted clock of `aula check`.
- 039d5b0: `reference/narration.md` is the one file for pronunciation. `METHOD.md`, `RULES.md` and `reference/kits.md` link to it. `reference/cli.md` is the one file for `warningsAreErrors`; `METHOD.md` and the `aula-video` skill name the field and link to it. `RULES.md` says who can change a rule, and the other docs link to it. The `aula-video-research` skill links to the length target in `RULES.md` and gives no number. `reference/narration.md` has no engine internals and no instruction to change aula. The docs and comments have no history.
- 4eed66f: Every video reserves the notice band at the bottom of the frame, with or without a notice (ADR 22). The layout of a video no longer depends on its notice or its voice: `toEdge(m.DOWN)` and `toCorner` always stop above the band, and `notice-overlap` checks every video. A video with no notice draws nothing in the band, which stays the background of the theme. `noticeBand` is gone from `@beff/aula`, `stage.noticeBand` is always a rect, and the engine's generated `NOTICE_BAND` constant gives the band's share. The WIT drops `set-notice-band` and the `notice-band` field of the export options, and the renderer takes no notice band.
- dd60f33: `aula check` notes for a word that has a reading for one reader but none for the other now name the missing reading: `phonemes` when a word has no phonemes (a voice that reads phonemes says its `say`) or `text` when a word has no `say` (a voice that reads text says it as written). The note kind is `reader`. The engine names the readers of a word `phonemes` and `text`: `@beff/aula` exports the `Readers` type in place of `Providers`. The narration catalog gives the sentence limit as `sentenceWords` in place of `chunkWords`.
- 093374e: `RULES.md` tags each method rule with `[check]` and each engine error with `[core]`, by finding code. Scripts 5 names `sentence-too-long`, Scripts 12 names the narration error codes, and the music and camera errors name their codes.
- 26f6770: The notice of a voice is decided in one place: the catalog of the engine. `voice.notice` gives the notice of a voice when its licence needs one, and `run-notice(voice, video)` gives the notice of the voice, the notice of the video, or both (with the voice notice first). `renderChapter` takes the required `voice` option and draws its notice in the fixed notice band; `aula check` draws only the notice of the video.

  `resolveVideos` no longer takes a voice or a notice: `theme.narration.narrator` is only a recommendation and `theme.picture.notice` is only what the author wrote. The build resolves the voice with `effectiveVoice`, the export uses `run-voice`, and the player draws the chapters again for a new voice without resolving the entry again. `withVoiceNotice`, `VOICE_NOTICE`, `nonCommercial`, `recommendedVoice`, `LazyVideo.recommended` and `--notice` are removed. `picture.notice: false` removes only the notice of the video; the notice of a non-commercial voice still shows. The MP4 tags and log line use `run-notice` and `voice.notice`.

## 0.34.0

### Minor Changes

- f62c65f: New command `aula install`. Run `npx -y @beff/aula-cli@latest install` to install or update aula. It adds `@beff/aula`, `@beff/aula-cli` and `@beff/aula-method` at the exact version of the command, and `typescript` and `@types/node`, with the package manager of the lockfile (npm when there is none). It writes a `tsconfig.json` when there is none. It links the skills of `@beff/aula-method` into `.claude/skills/` and `.agents/skills/`. A failed step (for example, no permission to write `.claude/`) does not stop the other steps: it is an `install-failed` error that tells what to do next.

  The out-of-date line and the `version-mismatch` hint now name this command. The docs no longer tell you to install the skills from GitHub or to link them by hand.

- a7575d4: `index.ts` is no longer special (#1588): a repository is a folder whose `aula.json` names its entry module. A folder with no `aula.json` stops each command with `error[no-aula-json]`, and its hint gives the file to create. The error `not-index` is gone: a wrong default export is `not-entry`. The bundle of `aula web` and `aula site` resolves `./foo` only to `./foo` or `./foo.ts`, as Node does, not to `./foo/index.ts`.
- f22d6e2: No `aula` command takes a folder argument (#1589). The repository is the current folder: run `aula check`, `aula web` and the others in the folder of `aula.json`, and `--repository <folder>` reads the `aula.json` of another folder. A command reads that one folder only: there is no search of the parent folders, and the `not-repository` error is gone. `aula tokens --video <id>` reads the texts with the lexicon of that video. The method's skill and rules show the commands with no folder.
- 39d1ff3: Chapters are lazy parts, as the thumbnail is: write `chapters: [() => import("./first-chapter.ts")]`. The entry of a site then holds only the titles, the themes and the thunks. The page imports it and calls `video.thumbnail()` to draw a card, and loads the chapter files of a video only when it plays that video. `aula check` of whole videos, `aula site` and `aula web` fail with `chapter-static-import` when an `import` statement brings a chapter module into the entry or into a thumbnail module.

  The page lists the videos from the site bundle that `aula site` and `aula web` write, and loads no chapter to list them. `aula site` and `aula web` draw no thumbnail: `aula check` draws each one and finds a thumbnail that throws.

- d95b99e: The minimum text size is 28 (#1544). `layout-tiny` warns at a text below font size 28 (it was 14): at 28 a text stays readable on a phone in portrait. Storyboards 7 of the method's rules says so: a picture that needs smaller text has too much text, so show fewer words or show a part of the object larger. The default theme draws the kicker, the docked heading and the docked chapter number at 28 (they were 20, 24 and 16).
- 5847e18: `theme.music.track` is required for a video with music (#1629): there is no default track, and a video with music and no track is the error `track-missing`. The tracks are `"major-107"`, `"major-125"` and `"minor-94"`. `"major-107"` is aula's original music (D major, D A Bm G, 107 BPM), the only music of aula 0.33.0 and older; `"major-125"` and `"minor-94"` are new in this release. When you upgrade, set the track that your videos should keep in the repository's theme: `m.mergeTheme(method(), { music: { track: "major-107" } })` keeps the music of aula 0.33.0.
- 34228e3: aula now requires Node 26. In Node 24 (V8 13.6), a worker thread of the pool that tiers up a WebAssembly import wrapper could free a wrapper that the code GC had already freed, and the process died with SIGTRAP (`Check failed: jit_page_->allocations_.erase(addr) == 1`). The V8 14.6 of Node 26 has a new wrapper cache without this defect. When `node --version` is older, put Node 26 first on `PATH`: `export PATH="$(dirname "$(npx -y node@26 -p process.execPath)"):$PATH"`.
- 421b677: Spanish is the language `"es"` (#1590): the `language` of `aula.json`, `NarrationLanguage` and `aula tokens --language es`. `"es-419"` is no longer a language of aula. The voice gives the accent, as in English.
- eba6ed9: A new timed warning of the method, `text-brief`: a text that is on screen for less than its reading time (2 s and 0.2 s for each word, or 3 s and 0.2 s for each word from 10 words, over the words of all the texts of its move). Each `TimedMove` gives the texts that it shows, with their words and their seconds on screen.
- 2812f84: The thumbnail of a video is a module of its own: `AulaVideo({ thumbnail: () => import("./thumbnail.ts") })`, and the module exports `AulaThumbnail((theme) => mobject)`. The bundle of a site is split at each `import()` into files in `code/`.
- 365f19d: The aula command says when aula is out of date. `check`, `timeline`, `preview`, `export`, `site` and `web` print one line on stderr while a newer `@beff/aula-cli` is on npm: `aula 0.33.0 is out of date: 0.35.0 is the latest. Update the three aula packages and read their changelogs.` The command asks the npm registry at most once a day, with no wait, and keeps the answer in `node_modules/.cache/aula/update.json`. The aula-video skill and the new "Update aula" section of METHOD.md tell the agent how to update.
- e6fa20b: When `@beff/aula`, `@beff/aula-cli` and `@beff/aula-method` have different versions, each `aula` command stops with `version-mismatch`. The error gives the three versions and a `pnpm add` hint. `--help` and `--version` still print.

### Patch Changes

- 3486a71: The method and the help of `aula web` and `aula export` name both ways to watch: the address of `aula web` on the person's computer, or the MP4 of `aula export` in Claude chat or a cloud session.
- a1f3d0a: Storyboards 5: a colour is never the only difference between two meanings. The text review asks for it.
- c58667f: Pictures 13 (#1536): dim a text with a grey colour (`m.GRAY_C`), not with opacity. The hint of `layout-contrast` now says: to dim a text, change its colour to a grey, not its opacity.
- 02484f8: Pictures 6 of RULES.md is now "Every number on screen is data": show a number, a scale step or a ruler only when it is true and the narration speaks it, and never label a picture as schematic, illustrative or fictional (issue #1538).
- 31c2acf: Pictures 4: a label is inside or next to the object that it names, with no legend or key in a corner; the picture review asks it.
- eb23bf7: A chapter that fails stops only itself (#1535). `aula check <folder> <chapter>` (and `timeline`, `preview`) reads and runs only the named chapters: the `timeline` of another chapter is not called, and the `other chapters:` line and the `others` field of `check --json` are gone. The diagnostic of an error that a chapter's code throws starts with `video <id>, chapter <id>: ` (the title card is chapter `title`). In `aula web`, a video with chapters that fail to read shows the diagnostics of every one of them. `aula site` and `aula export` run `aula check` first: an error (with `warningsAreErrors`, a warning too) means no output and exit 1. When a chapter of any video fails, `aula site` writes no site and prints every diagnostic. An import error of a module is Node's own error, as it is: the `stopped by an error in <chapter>` guess is gone.
- 35488d9: The method asks for less clutter (issue #1542). Scripts 3 of RULES.md: the narration names the source of an opinion, an estimate or a forecast one time, states an established fact plainly, and the attribution is never a label on screen. Scripts 10: the recap does not say each attribution and hedge again. Scripts 14 has no source lists and no rule for a language that aula does not have. METHOD.md: the storyboard header does not say what the sizes mean. The skills say each warning one time: `aula-video` has no copy of "A playlist-based repository", and `aula-video-research` has no text about effort levels.
- 3572059: The published `package.json` has no `devDependencies`, no `scripts` and no private package name.
- 5132e3a: `@beff/aula` is a peer dependency of `@beff/aula-method`, not a dependency: a project has one engine, its own `@beff/aula`.
- 8a7549d: `@beff/aula-method` ships the reference of aula in `reference/`: `chapters.md`, `api.md`, `kits.md`, `cli.md`, `narration.md` and `site.md`. `METHOD.md`, `RULES.md`, `REVIEW.md` and the READMEs of the three packages link to these files, not to GitHub, so an agent reads the docs of the installed version.
- 317840e: RULES.md tags each rule that `aula check` runs with its code, so a finding such as `layout-tiny` leads to its rule. The index exports `textBrief`, as it exports the other rules. The package description is clearer.
- acefb39: The Narrator dialog of the player shows the id of each voice after its name (`phonon/maeve`), the value that `theme.narration.narrator` takes. METHOD.md (The look) tells the agent where the narrators are listed (`NARRATORS` of `@beff/aula`), which narrators a video's language has, how to give them (id and name), where the person hears them (the player of a video on https://aula.lucasavila.com/en/, /pt-br/ or /es/) and where the chosen id goes.
- 9c04831: Ship aula's LICENSE in each package and the license texts of misaki (Apache-2.0) and spaCy (MIT) in `dist/licenses/`, and add keywords to the manifests.
- c48a768: When the person cannot open an address of the agent's machine (Claude chat, a cloud session), the method gives the MP4 of `aula export` as the watch gate instead of `aula web`.
- 3313402: The narration languages and the voices are one registry in Rust, which the engine gives as its catalog (`site.catalog()`, `site.voiceFiles`, `site.runVoice`). TypeScript has no table of its own: `NARRATORS`, `VOICES`, `NARRATION_LANGUAGES`, `speaks` and `CHUNK_WORDS` are gone. `Voice` is the record of a voice in the catalog (id, name, gender, locale, license, files), and a narrator is its id, a `string`. Read a voice with `catalogVoice(catalog, id)` and a language with `catalogLanguage(catalog, language)`. The `NarrationLanguage` of the code is `"en" | "pt-br" | "es"`; `aula.json` keeps `"en"`, `"pt-BR"` and `"es"`. A wrong `language` in `aula.json` is now `(language) expected one of "en", "pt-BR", "es", received: "fr"`. The site page reads the catalog from the site bundle, and its data names the aula-voice weight file and the voices of the site in its language.
- 2d87815: `warningsAreErrors` is a field of `aula.json`, not of the video code (#1652). `"warningsAreErrors": true` makes `aula check`, `aula export` and `aula site` report each warning of every video of the repository as an error. The default is false. `AulaVideo` and `AulaSeries` do not take the field. To migrate, remove `warningsAreErrors` from `AulaVideo` and `AulaSeries`, and add `"warningsAreErrors": true` to the `aula.json` of the repository.

## 0.33.0

### Minor Changes

- ab16e46: Latin American Spanish narration (es-419) (#1418, #1440): a repository whose `aula.json` has `"language": "es-419"` speaks with its own aula-voice model (release v0.0.1-es-419, trained on Kokoro `ef_dora`), never with the English one. The player shows its text in Spanish, and the subtitle track of `aula export` is `spa`. The estimate speaks 16.0 characters a second. `fast-chapter` is 165 words a minute and `long-paragraph` 40 words for an es-419 repository, as for pt-BR. The 25 Phonon 40M es voices (CC BY-NC 4.0, non-commercial: they show the notice) speak es-419 videos: the `es-mx` voices first, then the `es-es` voices. `fixtures/language-es` is the example repository.

### Patch Changes

- 24d6f80: One nullish value (#1466): `null` and `undefined` mean the same absent value in the framework's types and checks (`== null` / `!= null`, `T | null | undefined`), so a rule or kit may pass either spelling for an absent option. Well-formed videos behave as before.
- Updated dependencies [92c7424]
- Updated dependencies [9e8cc86]
- Updated dependencies [a54075d]
- Updated dependencies [156da68]
- Updated dependencies [ab16e46]
- Updated dependencies [474f50d]
- Updated dependencies [b74afab]
- Updated dependencies [cacee0e]
- Updated dependencies [ca25a38]
- Updated dependencies [8b7aff2]
- Updated dependencies [277ddcf]
- Updated dependencies [24d6f80]
- Updated dependencies [51bb739]
- Updated dependencies [f8993e7]
  - @beff/aula@0.33.0

## 0.32.0

### Minor Changes

- 16542f8: Brazilian Portuguese narration (#1429): a repository whose `aula.json` has `"language": "pt-BR"` is checked, previewed, exported and played in Brazilian Portuguese. `aula/aula` speaks it with the aula-voice model of pt-BR (release v0.0.1-pt-br, distilled from Kokoro's `pf_dora`), read by eSpeak NG `pt-br` through misaki's `EspeakG2P` with aula's Portuguese lexicon rules (units after a number, symbols alone, file names, powers, amounts in reais and percents; no English rule runs). Its durations time `check`, `timeline` and `preview` as English does, `export` writes `por` on the subtitle track, and the example repository `examples/language-pt-br/` shows it. The method's limits for pt-BR are 165 words a minute and 40 words a paragraph (given in the repository's `theme.ts`); the estimate speaks 15.7 characters a second.

### Patch Changes

- Updated dependencies [3c42e96]
- Updated dependencies [3c42e96]
- Updated dependencies [16542f8]
- Updated dependencies [b6ebecc]
  - @beff/aula@0.32.0

## 0.31.0

### Minor Changes

- d9fa965: Rename a chapter's `rows` to `timeline` (#1419): `AulaChapter({ rows })` is now `AulaChapter({ timeline })`, with no alias for the old name — a chapter that gives `rows` is an error (`AulaChapter: a chapter has no field rows`), so rename the field in each chapter module. The type `Row` is now `TimelineItem` (`SayRow` is `SayTimelineItem`), the items of a chapter in time order are its timeline, and `aula timeline --json` gives each chapter's `items` instead of `rows`. Finding and error messages say item and timeline instead of row.
- be961ea: `aula tokens --language pt-BR` gives Kokoro v1.0's token ids for Brazilian Portuguese: eSpeak NG `pt-br` through misaki 0.9.4 `EspeakG2P`, with the version left unset, then the same batches and the same token table as the British path. The flag takes no folder. With no `--language`, the tokens stay the British ones. It runs in the engine, with the eSpeak NG component. It needs no Python (#1422).

### Patch Changes

- Updated dependencies [d9fa965]
- Updated dependencies [be961ea]
  - @beff/aula@0.31.0

## 0.30.0

### Minor Changes

- ccb1c2d: An opt-in base theme of the method (#1402): `AulaVideo` and `AulaSeries` take a `base`, a part of a theme laid over `m.theme` and under the `theme` parts (the nearest `base` applies), and `@beff/aula-method` exports `method(config?)`, the base theme of the method (its style values and its rules, configured ESLint-style with `config.rules`). A part that gives `ruleSet` now adds its rules to the parts before it, nearest part winning per rule id, instead of replacing the whole list. `aula check` warns `theme-no-base` when no base applies to a video (`base: {}` uses only the core). `rules` stays exported for a project that builds its own base theme.
- bf20979: The style rules of `aula check` move out of the core into `@beff/aula-method` (#1392). The core holds no style rule: it gives read-only facts (the stage after each animation, with measured boxes and a spatial query, the text of each paragraph and chapter, the narrator's clock of each move and paragraph, the videos of the folder) and calls the hooks of the rules of the theme, `theme.ruleSet` (`Rule`, `Hooks` and the fact types are exported from `@beff/aula`). `rules` of `@beff/aula-method` has every rule that was in the engine, with the same codes, messages and hints; a kit gives them in the `ruleSet` of its theme, and adds its own rules on the same API. `paragraph(notes, check)` loses its `check`, and `Check`, `Finding`, `CheckedParagraph`, `CheckedChapter` and `Screen` are removed: a paragraph check is now a rule with a `paragraph` hook. A video whose theme gives no rules gets no style finding. A rule that throws is an error (`rule-threw`).

### Patch Changes

- b62d451: Each package ships its `CHANGELOG.md` in its tarball, so a bump finds the release notes in `node_modules`, and each README has an Upgrading section that points to it (#1401, #1399). The entries of 0.28.0 and 0.29.0 now also state the migration for `caption-overlap` (move each flagged text above y −2, Pictures 12), for `layout-contrast` (use a colour with a contrast of 4.5:1 or more on its background) and for the removal of `--voice` from `check`, `timeline` and `preview` (remove it from each script that passes it to those commands).
- Updated dependencies [ccb1c2d]
- Updated dependencies [b62d451]
- Updated dependencies [63e601c]
- Updated dependencies [885e078]
- Updated dependencies [7165121]
- Updated dependencies [74cc3fa]
- Updated dependencies [bf20979]
- Updated dependencies [bf5ac3c]
  - @beff/aula@0.30.0

## 0.29.0

### Patch Changes

- 8a8a722: `aula check` warns `layout-contrast` when a text has a contrast below 4.5:1 on its background (#1387): after each move, each visible text (the chrome included) is measured against the frame background and the filled regions drawn under it that cover it, mixed in draw order; a text over a picture is not checked. A fade or colour change that passes through low contrast mid-move is not flagged. To fix a warning, use a colour with a contrast of 4.5:1 or more on its background.
- Updated dependencies [3897f38]
- Updated dependencies [8a8a722]
- Updated dependencies [1ba872e]
- Updated dependencies [5a82936]
  - @beff/aula@0.29.0

## 0.28.0

### Minor Changes

- b981c0a: Caption band (#1356): the bottom quarter of the frame (y below −2), where captions show. `aula check` warns `caption-overlap` when a text of the content is in the band after a move (a text in the notice band gets only `notice-overlap`, and a text out of the safe area only `layout-frame`; a shape in the band is no finding). `aula preview` draws the top of the band as a thin amber dashed line. Captions are always at the bottom: `theme.captions.position` is removed, and the web player loses the Caption position setting (`aula.captions.position`); a stored value is ignored. The method gains Pictures 12. To upgrade, move each text that `aula check` flags with `caption-overlap` above y −2 (Pictures 12).

### Patch Changes

- Updated dependencies [0a388dc]
- Updated dependencies [b981c0a]
- Updated dependencies [b56d5bf]
- Updated dependencies [4c0dcd7]
- Updated dependencies [886a0d8]
- Updated dependencies [3969bb3]
- Updated dependencies [bf1af41]
- Updated dependencies [03d501a]
- Updated dependencies [4ce748f]
- Updated dependencies [b6a1c4f]
- Updated dependencies [cb245ac]
- Updated dependencies [07867e6]
- Updated dependencies [c0a0530]
- Updated dependencies [291b25a]
- Updated dependencies [9060ba9]
- Updated dependencies [b16c3d9]
  - @beff/aula@0.28.0

## 0.27.0

### Patch Changes

- Updated dependencies [ca0fda8]
- Updated dependencies [2e1ec32]
- Updated dependencies [aa1272c]
- Updated dependencies [46fd228]
- Updated dependencies [29e4694]
  - @beff/aula@0.27.0

## 0.26.0

### Minor Changes

- 7400d79: One skill, `aula-video`, makes and changes a video (#1299). It replaces `aula-video-new`, `aula-video-edit` and `aula-video-polish`, which are removed. A video is a chain of assets (sources, script, storyboard, animation, and the look outside the chain): the skill makes the earliest asset that is missing or rejected, in the smallest part, and each asset after it, and keeps the others. So a request like "the script is great, redo the pictures" now has a skill. METHOD.md and REVIEW.md give one check for each finished asset (a text review of the script and the storyboard, and a picture review of each chapter) in place of the fixed roles, the numbered steps, the review rounds and the review of the whole video. The effort level now says whether to finish fast or to use the time, not a number of rounds. The Rewrites table has a row for the look.

### Patch Changes

- @beff/aula@0.26.0

## 0.25.0

### Patch Changes

- Updated dependencies [c5ca8f6]
- Updated dependencies [4a061b2]
- Updated dependencies [4ca4a22]
- Updated dependencies [4a061b2]
- Updated dependencies [f3b7f26]
- Updated dependencies [889e7af]
  - @beff/aula@0.25.0

## 0.24.0

### Patch Changes

- dfcd7b7: The Node and CLI packages keep one copy of each shared helper, in the lowest package all its users import, and the copies that disagreed now act the same (#1269):

  - `@beff/aula` exports `tagText`, and `@beff/aula-method`'s `paragraph` uses it: a bad escape or a line break in its text is the core tag error at its line, not a plain error with no mechanism message.
  - `aula check` prints the total time of a series with `formatDuration`: 119.6 seconds is `2 min 0 s`, never `1m 60s` (`0.0s` is now `0.0 s`).
  - A missing ffmpeg is the same `AulaError` (`ffmpeg is not on the PATH`, hint `install ffmpeg`) from `aula export` and from a render task's ffmpeg: one spawn helper in the CLI, with an optional stdin feeder.
  - `aula site` and `aula web` read a package in `node_modules` where the host really loaded it (the nested copy `aula export` uses), and a file named `..x` inside a folder is inside it.

- Updated dependencies [2fc505c]
- Updated dependencies [94991a1]
- Updated dependencies [dfcd7b7]
- Updated dependencies [6b987f9]
- Updated dependencies [9d31c5f]
  - @beff/aula@0.24.0

## 0.23.0

### Patch Changes

- Updated dependencies [c35a452]
- Updated dependencies [f850c76]
- Updated dependencies [0925683]
- Updated dependencies [210b7c6]
  - @beff/aula@0.23.0

## 0.22.0

### Minor Changes

- The effort levels have new names (#1232): `draft` is now `fast`, `normal` is now `standard` (the default), and `full` is now `thorough`. The old names are removed, with no alias. The rounds of each level do not change. A level sets only the picture work: the research, the rules and the text review against the sources are the same at each level.

  A new skill, `aula-video-research`, finds the sources for a video and saves one file of word-for-word extracts for each source in `notes/<video>/`. `aula-video-new` follows it first when a request gives a subject and no sources. A project must link the new folder `skills/aula-video-research` into its skills folder, as it links the other three.

- 6305992: The skill `aula-video-improve` is now two skills, each with one job (#1227). The name `aula-video-improve` is removed, with no alias:

  - `aula-video-edit` makes the changes that the person asks for (or applies a list of review findings), then does only the reviews that the Rewrites table names, one round, on the changed paragraphs and chapters.
  - `aula-video-polish` raises the quality of a video that exists, with no specific request. It runs the reviews of the target level (default `normal`) on the video as it is. Only "full quality" sets `full`.

  A project that links `skills/aula-video-improve` into its skills folder must remove that link and link the two new folders `skills/aula-video-edit` and `skills/aula-video-polish` in its place.

### Patch Changes

- @beff/aula@0.22.0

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
- 61ba4f7: Breaking: a reading has `say` and `phonemes` at the same level (#1132). `say` is text that every provider of voices reads; `phonemes` has the phonemes of each provider that reads phonemes, keyed by the provider (only `aula`). A provider says its phonemes, else the `say`, else the word as written. The provider tables of #1071 are gone:

  - `pronounce("GB", { aula: { say: "gigabytes" }, phonon: { say: "gigabytes" } })` is now `pronounce("GB", { say: "gigabytes" })`.
  - `pronounce("Mobject", { aula: { phonemes: "ˈɛm ˈɒbʤɪkt" }, phonon: { say: "M object" } })` is now `pronounce("Mobject", { say: "M object", phonemes: { aula: "ˈɛm ˈɒbʤɪkt" } })`.
  - `lexicon: { aula: { GB: { say: "Great Britain" } }, phonon: { GB: { say: "Great Britain" } } }` is now `lexicon: { GB: { say: "Great Britain" } }`, and a kit's lexicon is spread as `lexicon: { ...lexicon, … }`.

  `aula check` gives an error for a reading with no `say` and no phonemes, a key of a reading that is not `say` or `phonemes` (the old tables too), and phonemes for a provider that reads text (`phonon`). The types `Readings` and `TextReading` are gone; `Reading` is the new form, and `ProviderPhonemes` is the type of its `phonemes`. The skill's rule "Said right" shows the new form.

- b9ecf86: Breaking: the API of `m`, the mobjects and the scene `s` has only Manim CE's names (#1133). These aula names are gone; use the Manim way:

  - `mob.becomePointsOf(other)`: `mob.become(other)` with an object of the same shape.
  - `s.canvas()`: `s.getTopLevelMobjects()`, or `m.VGroup(...s.getTopLevelMobjects())` for one group.
  - `mob.fitWidth(w)`: `if (mob.width > w) mob.scaleToFitWidth(w)`.
  - the `numDashes` option of `m.DashedLine`: `dashLength`, or `m.DashedVMobject(m.Line(a, b), { numDashes })` for an exact count.
  - `m.Polyline(...points)`: `m.VMobject().setPointsAsCorners(points)`.
  - `m.settle(anim)`: `anim.begin(); anim.finish();`.

  `m.VMobject()` is now named `VMobject` in errors (it was `VGroup`). The few names that are not in Manim on purpose are in the table "Names that are not in Manim" of the API docs, and a test fails on a new one.

- 36d8265: Breaking: `@beff/aula` no longer exports `phonemize`. Test a reading with the CLI: `aula tokens <folder>` reads JSON lines `{"text"}` on stdin and prints the phonemes that the narrator reads, with the lexicon of the video of the folder (#1131). The skill and the docs name only this way.
- 1e66fea: Breaking: the `title` of `AulaVideo` and the `heading` of `AulaChapter` take only `` say`…`  `` (#1128). Each text that the narrator speaks is a `say`; a plain string is only for text that is never spoken (ids, the `title` of `AulaSeries`, the `metaphor`). A plain string there is a type error, and at run time an error at the line of the call with the fix: `` AulaChapter: write heading: say`…`, not a string ``.

  - `heading: "Double the side"` is now `` heading: say`Double the side`  ``.
  - `title: "Inside the Rust Engine"` is now `` title: say`Inside the Rust Engine`  ``; import `say` in the video module.

  `narrationScript` takes the `titleParts` of the title, not its `title` string. ADR 07 has the decision and the rule for a new field of the API: a field that the narrator speaks is a `SayRow`, any other text is a string. The skill's rule "Said right" shows only the `say` form.

- 063e36e: `aula timeline` is the one text view of a video (#1130). It prints each finding of `aula check` under its row, the notes, the pace and the count line of `check`, and it exits with code 1 on an error. With an error, the rows have `-` in place of a second. `aula timeline <video> <chapter>:<line>` prints only the paragraph of that line. `aula timeline --json` prints the whole model of the video: the keys of before stay, with the counts of `check --json`, the findings and the notes, and each row with its line, second, text, findings and the name of its still.

  Breaking changes:

  - `aula script` is removed. The agent reads `aula timeline`; the person reads and hears the video in `aula web`.
  - `aula preview` writes only pictures: no `moves.md` (#1124). It prints no warnings: the errors that stop it, the paths of the contact sheets, and the count line.
  - `aula check` prints its findings in the order of `aula timeline`.

  The skill says "run `aula timeline`" in place of "read `moves.md`", and the `[preview]` tag of RULES.md is now `[core]`.

### Patch Changes

- 21d71ff: The `aula` command has one table of its commands: the parser, the list of the commands and the help of each command come from it (#1142).

  - `aula <command> --help` and `aula help <command>` print the usage of that command: its line, its arguments, its options and its description. `aula help` and `aula --help` print the list of the commands.
  - `aula --version` (or `-V`) prints the version of `@beff/aula-cli`.
  - Breaking: `aula` with no command prints the list of the commands on stderr and exits with code 1.
  - Each argument error has one form, with the hint `` run `aula <command> --help`  ``: `missing <out>`, `unexpected argument <x>`, `unknown option -j` (also a short option), `--json is given two times`, `aula check takes no --video`.
  - `--port N` and `--host H` are now written `--port <port>` and `--host <host>`.
  - METHOD.md links to the command list of the CLI and does not copy it.

- afc8a03: `aula export` is only to give a file to a person. The method, the docs and `aula --help` now say so, and give a table of the command for each check: `aula check`, `aula timeline` and `aula script`, `aula preview`, and the person in `aula web`.
- 5adce21: Breaking: the style of a video is one field, `theme` (#1157). A theme has four groups: `picture` (the colours, sizes and fonts of today's theme, and the font files `fonts` and the `card`), `narration` (`narrator`, `paragraphPauseSeconds`, `sentencePauseSeconds` and the `lexicon`), `captions` (`on`, `size`) and `page` (`accent`). `m.theme` is the complete default theme. `AulaVideo` and `AulaSeries` take a part of a theme (`m.ThemePart`): the parts are laid over `m.theme`, from the repository series down to the video, and for each field the nearest part wins; the font files and the words of the lexicon add up. `m.mergeTheme(...parts)` lays parts over each other in code, for a kit with a video.

  `aula check` (and each define call) reports a group, a field or a value that a theme does not have, at its line.

  To upgrade:

  - `AulaVideo({ theme, card, fonts, lexicon, recommendedNarrator, pauseBetweenParagraphsSeconds, pauseBetweenSentencesSeconds })` becomes `AulaVideo({ theme: { picture: { ...theme, card, fonts }, narration: { lexicon, narrator, paragraphPauseSeconds, sentencePauseSeconds } } })`; the same in `AulaSeries`.
  - A kit exports one part of a theme: `export const theme: m.ThemePart = { picture: { … }, narration: { lexicon } }`. A video that adds to it: `theme: m.mergeTheme(kit.theme, { narration: { narrator: "phonon/maeve" } })`.
  - `Heading.theme` is the complete theme of the video: read `heading.theme.picture.accent`, not `heading.theme.accent`.

- 8a0d692: The skill says each thing in one place: METHOD.md, RULES.md, REVIEW.md and the two skills link to the one place, and to the docs, in place of copies. The steps, the roles, the review rounds, the effort levels and the rules do not change (#1122).
- 820f3fb: The skill names each command one time, with one job: `aula timeline` is the view of the agent (the rows, their times and their findings), `aula check` is the gate (the same findings, with no rows), `aula preview` makes the pictures for the image tool, and `aula web` is only for the person, who watches and listens. Each step uses them the same way (#1121).
- 5b76215: The skill: a report gives one line for each contact sheet that the agent opened, with what the sheet shows or the defect on it, not only the file name. The line proves that the agent read the pixels of the picture.
- 552e2bc: The skill says the tool action and the files: open each contact sheet with the image tool, list the opened files in the report, and check the readings of the words as text. It no longer tells the agent to "look at" the sheets or to "listen".
- 0b22438: The skill gives goals and exits, not rituals (#1121). Each step ends on the results of its tools: `aula check`, `aula preview` with no warning, and one line for each opened sheet. At `normal`, each review has one round: one text review, one picture review for each chapter, then the review of the whole video. The polish of step 8 is now part of step 7. The coordinator gives the chapters to agents by the context that each chapter needs, not by a fixed number. The briefs are a short list of what each brief must have. The skill tells the real limit: the commands are fast and free, and only what the agent reads (each sheet, each long output) uses its context.
- Updated dependencies [dfa6a06]
- Updated dependencies [a034342]
- Updated dependencies [8260945]
- Updated dependencies [550b7f5]
- Updated dependencies [7a9fa11]
- Updated dependencies [b336d1f]
- Updated dependencies [61ba4f7]
- Updated dependencies [5adce21]
- Updated dependencies [b9ecf86]
- Updated dependencies [c6fe957]
- Updated dependencies [36d8265]
- Updated dependencies [3cacc89]
- Updated dependencies [1e66fea]
- Updated dependencies [498e050]
- Updated dependencies [3c7e7ba]
- Updated dependencies [f4e6f2d]
- Updated dependencies [7412fad]
  - @beff/aula@0.21.0

## 0.20.0

### Minor Changes

- ad8f2ac: The aula skill has an effort level: `draft`, `normal` or `full`. It sets the number of review rounds of a video. Each round starts a new reviewer, so fewer rounds make a video faster and cheaper.

  - `draft`: one text review and one picture review on each chapter. The fixes get no second review. There is no review of the whole video and no polish.
  - `normal`: two rounds at most of each review, the review of the whole video, and the polish findings of the first round. This is the default.
  - `full`: the loop limits of earlier versions, and each polish finding.

  Ask for the level in words, for example "a quick draft" or "full quality". With no such words, the level is `normal`. The findings of `aula check` and `aula preview` are fixed at each level. When the review rounds end with open findings, the coordinator gives them to you with the video.

- a553888: The aula skill is now two skills:

  - `aula-video-new` makes a new video, from step 0 to step 9, at the effort level of the request. The default level is `normal`.
  - `aula-video-improve` continues, changes or polishes a video that exists. It runs `aula check`, then the text and picture reviews of the target level on the video as it is, then the fixes, the polish and the watch. It keeps no state: it does the reviews again. A change of the script or the pictures goes through the reviews for the changed paragraphs only.

  Each skill is a folder: `skills/aula-video-new/SKILL.md` and `skills/aula-video-improve/SKILL.md`. The steps that both skills use are in `METHOD.md`. The package has no `SKILL.md` at its root now.

  To update a project skill:

  1. Replace each path `node_modules/@beff/aula-method/SKILL.md` with the path of the skill that it wraps, for example `node_modules/@beff/aula-method/skills/aula-video-new/SKILL.md`.
  2. Name the skill: "follow the skill `aula-video-new`". A project skill for both jobs names both skills, and says which request goes to which skill.
  3. If you linked the old skill into the skills folder of your agent, link the two new folders in its place. Keep them in the package: they read `METHOD.md`, `RULES.md` and `REVIEW.md` from it.

### Patch Changes

- Updated dependencies [f63529a]
  - @beff/aula@0.20.0

## 0.19.2

### Patch Changes

- Updated dependencies [a1d3b93]
  - @beff/aula@0.19.2

## 0.19.1

### Patch Changes

- Updated dependencies
  - @beff/aula@0.19.1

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

### Patch Changes

- Updated dependencies [97f6fc4]
- Updated dependencies [5dbcb0a]
- Updated dependencies [51ecafd]
- Updated dependencies [692d12f]
- Updated dependencies [bb631aa]
- Updated dependencies [aa3d05c]
- Updated dependencies [772fe5f]
  - @beff/aula@0.19.0

## 0.18.0

### Minor Changes

- d09e696: Every folder has an `index.ts`. A group of videos is `defineSeries` (#1003).

  - Each command reads only `<folder>/index.ts`. With no `index.ts`, it stops: `no index.ts in <folder>: export default defineProject(...) or defineSeries(...)`. There is no folder scan, no order prefix and no section folder.
  - `defineSeries({ id, title, videos, recommendedNarrator?, theme?, card?, fonts?, lexicon? })` lists its videos and nested series in order. A video uses its own value of each optional field, else the value of the nearest series above it, as a whole value.
  - `defineProject`, `defineSeries({ id, title, videos })` and `defineChapter` need an `id`: lowercase letters and digits, in words joined by one `-`. It is the URL of a video, its name in `aula check` and in `--video`, and the chapter name (`double-the-side`, with no number; a chapter id is not `title`). The title is a display string only.
  - `preview`, `export`, `script` and `timeline` take `--video <id>` on a series.
  - `aula site --title` and `--voice` are removed: the title and the voice come from `index.ts`.
  - The web app shows the id of each video under its title.

  To migrate: add an `id` to each `defineProject` (its folder name without the number prefix keeps its URL) and to each `defineChapter`. A chapter name loses its `NN-` number: `01-double-the-side` is now `double-the-side`. Add an `index.ts` with `defineSeries({ id, title, videos })` that imports and lists the videos of a folder.

### Patch Changes

- Updated dependencies [5d01300]
- Updated dependencies [d09e696]
- Updated dependencies [9d966a3]
- Updated dependencies [2a39ed3]
- Updated dependencies [0602fdc]
- Updated dependencies [1d6912f]
- Updated dependencies [6d162e5]
- Updated dependencies [d82ffae]
- Updated dependencies [f76a441]
- Updated dependencies [e18c388]
- Updated dependencies [f9c8ac0]
  - @beff/aula@0.18.0

## 0.17.0

### Minor Changes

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

- 44799d8: `@beff/aula` exports `phonemize` (#894). `await phonemize(text, lexicon)` gives the phonemes that the narrator reads for a text, with an optional project lexicon. It loads the engine and the G2P data on its first call, so it needs no setup, in Node and in a Vitest test. Use it to test a reading before the narration: `await phonemize("aula", { aula: { say: "ow la" } })`. `@beff/aula/text` stays private. In `@beff/aula-method`, rule 12 of RULES.md names this import in place of `@beff/aula/text`, which the published package does not export.
- 2e3fa0a: SKILL.md step 5 and the animator brief name `node_modules/@beff/aula/dist/index.d.ts`, the type declarations that `@beff/aula` ships. The names of `m` are in the block `declare namespace m` at the end of that file. Before, they named `dist/engine.d.ts` and `dist/manim.d.ts`, which the package does not ship (#873).
- 06c837c: SKILL.md has a new section, "When aula is wrong". It tells an agent how to report a problem of aula on GitHub: check that the problem is in aula, search the open issues, write the report in one form, ask the person before it files, and name the issue at the workaround. The briefs of the animators and the reviewers point to it. A new GitHub issue template, `agent-report.md`, has the same fields (#897).
- 86eb75e: A transform of many objects into a path of many points no longer stops `aula preview` with a wasm trap (#861). The scene stores a straight morph as its two end outlines and one number for each frame, and the sampler of the web player and the export makes the outline of each frame. A move of 301 lines into a polyline of 600 points over 6 seconds needed 9.4 GB in the recorder and a scene of 1.1 GB; it now needs about 110 MB and a scene of 11 MB, and a longer move needs about the same. The pictures do not change. The scene format is version 2: the engine and the player of one release agree.
- Updated dependencies [eab0799]
- Updated dependencies [44799d8]
- Updated dependencies [3306e5b]
- Updated dependencies [d81fb5b]
- Updated dependencies [9b76f92]
- Updated dependencies [98d86ce]
- Updated dependencies [86eb75e]
  - @beff/aula@0.17.0

## 0.16.0

### Patch Changes

- 51b4815: The narrator uses aula-voice 0.2.12. Its head makes breath and /s/ from a noise in time: sample n of the noise is a hash of n (aula-voice issue #146). Before, it used a fixed table of phases that repeated every 256 frames, and the output of that table was quieter than the model asked for. The first narration downloads the new model (approximately 34 MB). The audio changes; the word times can change too.
- a9c9fbd: The narrator uses aula-voice 0.2.13. It is the same model as 0.2.12 (arm 38), trained to step 100,000 in place of step 50,000. Only the weights change: the settings and the engine stay the same. The first narration downloads the new model (approximately 34 MB). The audio changes; the word times can change too.
- 60941eb: The camera mode `"drift"` moves 0.11 units to each side (was 0.25), in the same 64 s. Its speed is now that of `"push-in"`: at most 0.011 units a second (1.5 px a second at 1080p). Each mode moves the content, on average, at most 0.0115 units a second: a pan moves every point, a zoom moves the edges most. The safe area does not change, so `aula check` gives the same findings.
- 9851d4a: The narrator engine makes only the aperiodic noise in time of aula-voice v0.2.12. It no longer has the fixed noise table of the releases before v0.2.12, so the audio of those models would be wrong. The engine ignores the key `aperiodic_noise` of the model's `config.json`: v0.2.12 has it, and later exports of aula-voice do not. The audio of v0.2.12 does not change.
- Updated dependencies [51b4815]
- Updated dependencies [a9c9fbd]
- Updated dependencies [9851d4a]
  - @beff/aula@0.16.0

## 0.15.4

### Patch Changes

- 23d336a: RULES.md has a new rule, Scripts 14 "Rhythm and emphasis" (#841). The narrator has no emphasis control: it stresses the last content word of a sentence or a clause, and it pauses at each comma and full stop. So the script puts the key word last, puts the long part last, makes a contrast by word order (no "not X, but Y", no question that the narrator answers, no colon that holds back the answer, no fragment for effect), mixes the sentence lengths, and uses a comma only where the voice must pause. The rule changes word order, joins and commas, not facts, and it does not twist a sentence. Scripts 5 now says "Each sentence fits in one breath", and Scripts 9 says that the narrator states the question of the video. REVIEW.md has seven new marks for the text review, and SKILL.md step 1.4 refers to Scripts 14. No program checks the rule. No change to a project is necessary.
  - @beff/aula@0.15.4

## 0.15.3

### Patch Changes

- dae2e0e: The narrator uses aula-voice 0.2.10. It is the same model as 0.2.9, trained on for more steps (100,000 in place of 20,000) of its last fine-tune on Kokoro audio made at its own pitch. The settings are the same, so the engine does not change. The first narration downloads the new model (approximately 21 MB). The word times and the audio change a little.
- 3e0ddb2: The narrator uses aula-voice 0.2.11. It is 0.2.10 trained on for 100,000 more steps with a soft edge on its harmonic source: the harmonics above 2.5 kHz do not stop at once, but fall to zero at 5 kHz. The engine makes the same soft edge, and it checks the new setting `source_fade` of the model's `config.json`. The first narration downloads the new model (approximately 34 MB). The word times and the audio change.
- b571496: The build of the web app keeps the state of its loop in one place: one state (loading, working, settling, idle, failed, halted) and one function that changes it. A seek while the build waits for a speech now starts the build again in the new place. Before, a seek at that moment was lost: the chapter at the new place was not drawn, and the loading indicator stayed until the next seek.
- 0444256: `aula check` and `aula preview` give two new warnings on the density of the narration (#798). A paragraph of more than 45 spoken words (about 13 seconds) is a warning at the paragraph (`long-paragraph`): split it into paragraphs of 2 to 4 sentences. A chapter that speaks more than 185 words a minute, over its length with its pauses, is a warning at the chapter (`fast-chapter`): cut words, not pauses. The method's SKILL.md says how to fix each. No change to a project is necessary, but a project with long paragraphs gets new warnings.
- e9c63de: The pause after a paragraph is now 1.0 s (it was 0.25 s), so you hear a paragraph break. The pause between chapters is now 1.5 s (it was 1.0 s), and so is the pause after the title. Videos are about 6% longer.
- 8ea2f05: The timeline of the web app has the real length of each chapter. Before, a chapter that was not drawn had a length from its text (16.7 characters a second). Now, after the cue at the position, the build times each other chapter on the narrator's clock (the duration predictor alone, with no audio) and runs the engine's pass with no frames for the waits of its moves. It keeps only the length. It draws no picture and makes no audio for these chapters. The estimate is used only before the narrator loads.

  The download bar of the narrator's weight file uses the length of the pinned file. Before, it had no total when the server sent no length or a compressed body.

  The method gives the length target of a video in minutes on the narrator's clock (the length that `aula script` prints), not as a count of words.

- c688b3d: The engine mixes all the audio of a chapter: the speech and the music, with every fade and duck. `aula export` and the web app use the same mixer, so they give the same samples. The web app plays one audio for each chapter, and loads the stems of the music before the first play: the loading indicator says "Loading music…" while they load.
- 56e507a: The narrator checks the model's settings when it loads the model. The engine has the settings of the aula-voice model as constants (for example the harmonic limit and the window size). Each one must be in the model's `config.json` with the same value. If a value is different or missing, the load fails, and the error gives the key, the value in `config.json` and the value in the engine. The engine's weight file now keeps these settings, so its name changes and aula makes it again on first use.
- aa9b40b: The narrator uses the float32 weights of aula-voice 0.2.10 (`model.safetensors`) in place of the f16 file. The audio of the f16 file was far from that of the float32 model, so the narration now sounds as the model sounds on aula-voice's listening page. The first narration downloads the new model (approximately 34 MB in place of 21 MB). The word times and the audio change.
- 39173e5: The `long-paragraph` and `fast-chapter` warnings of `aula check` and `aula preview` count the words that the narrator speaks, not the written words. A number is its words: "In 2024 we had 1,024 users." is 11 spoken words, not 6. The narrator gives this count with its word times (`Timing.spoken`, `Speech.spoken`), and the narration of a chapter keeps it on each cue (`spoken`). An estimate of the narration has no count, so it gives no density warning.
- ac1af28: The method has new rules for the pace and the density of the narration (#811). Scripts 5 ("Spoken") asks for short, active sentences: one idea in each sentence, the main word first, no filler words, verbs and not nouns. It has three examples from the aula videos, before and after. Scripts 8 ("Paced") asks for one move for each spoken idea, a paragraph of 2 to 4 sentences (one mechanism, then a pause, with the last move in the pause), one new term in each paragraph, and about 750 to 1,000 words for a video of 4 to 6 minutes: cut words, not pauses. The text review of REVIEW.md reads each paragraph aloud and marks a passive sentence, a sentence that starts with a frame, a sentence with two ideas, and a paragraph with two mechanisms or two new terms, with the rewrite.
- d2b25be: The player of the web app keeps its state in one place: one state (paused, loading, waiting, held, failed, playing, ended) and one function that changes it. The page shows only what this state gives, so the loading indicator, the play button and the time cannot disagree. Playback, pause, seek and a chapter click work as before.
- 4502ead: The web player writes its page only when something that shows changes (#837). Before, on each animation frame it wrote the seek bar, its background, the time and the caption again, also when they did not change. Firefox then did the layout and the paint of the page again on each frame, and used about 60% of one CPU core while a video played. Now the time and the caption change only when their text changes, and the seek bar moves with a transform, which needs no layout. The seek bar looks the same. Its value for a screen reader changes once a second while the video plays, and at once on a seek or a pause.

  The loading splash also stops its spinner when it fades out. Before, a row that still loaded (for example the voice, when the first video was drawn before the narrator was ready) spun under the hidden splash, and Chromium did the style and the layout of the page again on each frame.

- d6c2cdf: aula draws its own scene in place of Lottie. The engine records each chapter as a scene. One sampler turns frame k into draw commands. The web app paints them with Canvas 2D in a render worker, and `aula preview` and `aula export` draw them with vello_cpu. lottie-web and velato are gone.
- 66253c8: The web app keeps the files that show, their list of videos and the chosen video in one place: one state and one function that changes it. Two fixes come from it. When you open a zip of two or more videos again, the chosen video is built from the new files. Before, its build stopped, and a seek to a chapter that was not drawn waited for ever. And in `aula web`, an edit on disk after a zip opened shows the folder's videos again. Before, the page ignored edits until a reload.
- Updated dependencies [dae2e0e]
- Updated dependencies [3e0ddb2]
- Updated dependencies [b571496]
- Updated dependencies [0444256]
- Updated dependencies [da1bcce]
- Updated dependencies [e9c63de]
- Updated dependencies [8ea2f05]
- Updated dependencies [94787f9]
- Updated dependencies [c688b3d]
- Updated dependencies [f62079c]
- Updated dependencies [56e507a]
- Updated dependencies [aa9b40b]
- Updated dependencies [39173e5]
- Updated dependencies [9983477]
- Updated dependencies [d2b25be]
- Updated dependencies [4502ead]
- Updated dependencies [d6c2cdf]
- Updated dependencies [66253c8]
  - @beff/aula@0.15.3

## 0.15.2

### Patch Changes

- f37a425: The narrator uses aula-voice 0.2.8. Its harmonic source stops at 2.5 kHz (5 kHz before), to remove a metallic sound near /t/ and /s/, and it has a last fine-tune on Kokoro audio made at its own pitch. The engine's band limit of the source changes to match. The first narration downloads the new model (approximately 21 MB). The word times and the audio change a little.
- 5ac3329: The music bed is about half as loud (6 dB quieter). It also fades in over about 4 seconds at the start of the video, in the export and in the web app.
- Updated dependencies [f37a425]
- Updated dependencies [5ac3329]
  - @beff/aula@0.15.2

## 0.15.1

### Patch Changes

- 67cd47e: The narrator uses aula-voice 0.2.8. Its harmonic source stops at 2.5 kHz (5 kHz before), to remove a metallic sound near /t/ and /s/, and it has a last fine-tune on Kokoro audio made at its own pitch. The engine's band limit of the source changes to match. The first narration downloads the new model (approximately 21 MB). The word times and the audio change a little.
- 7a2d39d: Web app: when the music bed starts or joins, its voice rises from silence over 1 second, so it does not begin at full level.
- db8b7b9: Web app: when Safari stops the audio clock while a video plays (tab in the background), the player freezes at the position, asks the browser to start the clock again, and continues when the clock runs, so a return to the tab can keep playing with no click.
- Updated dependencies [67cd47e]
- Updated dependencies [7a2d39d]
- Updated dependencies [db8b7b9]
  - @beff/aula@0.15.1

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
- Updated dependencies [a183523]
- Updated dependencies [8ca7c7a]
- Updated dependencies [f6db56f]
- Updated dependencies [b097107]
- Updated dependencies [853ca22]
- Updated dependencies [f3c0522]
- Updated dependencies [a4b2691]
- Updated dependencies [a85dd99]
- Updated dependencies [8831695]
  - @beff/aula@0.15.0

## 0.14.4

### Patch Changes

- 1a53a6f: The narrator uses aula-voice 0.2.7. It is the same 25 ms head window as 0.2.6, trained for 50,000 more steps. The first narration downloads the new model (approximately 21 MB). The word times change a little.
- Updated dependencies [1a53a6f]
  - @beff/aula@0.14.4

## 0.14.3

### Patch Changes

- 0e6c2b0: The narrator uses aula-voice 0.2.6. Its sound head uses a window of 600 samples (25 ms), not 1,200. The shorter window removes the click where a stop meets a vowel (for example, "Rust engine" and "about eight"). The model is a little smaller (about 8.5 million parameters). The first narration downloads the new model (approximately 21 MB). The word times change a little.
- Updated dependencies [0e6c2b0]
  - @beff/aula@0.14.3

## 0.14.2

### Patch Changes

- a235fbe: Web app: a later click starts a new audio unlock when an earlier out-of-gesture `resume()` is still waiting. Same-click play and document unlock still share one wait. Safari still keeps the click's pending `resume()` while interrupted.
- Updated dependencies [a235fbe]
  - @beff/aula@0.14.2

## 0.14.1

### Patch Changes

- cea7175: Web app: Safari keeps the click's `AudioContext.resume()` while the context is interrupted. Play does not replace that call after an await, and concurrent unlocks share one wait.
- Updated dependencies [cea7175]
  - @beff/aula@0.14.1

## 0.14.0

### Minor Changes

- 2a8612c: `aula export` always writes `<file>.srt` beside the MP4, and the web player shows the same captions under the picture (on by default, with a captions control next to mute).

### Patch Changes

- 9a8c361: Web app: after a pause and a switch away (a tab or a diff), play starts the sound again on Safari. While the audio is interrupted, the click calls `AudioContext.resume()` so Safari can keep that call for the gesture.
- Updated dependencies [9a8c361]
- Updated dependencies [2a8612c]
  - @beff/aula@0.14.0

## 0.13.5

### Patch Changes

- f4d318f: Pass diy `runStorage` into the check worker warm `tryTime` call so playlist `aula check` typechecks and runs after the cue G2P reuse change.
- Updated dependencies [f4d318f]
  - @beff/aula@0.13.5

## 0.13.4

### Patch Changes

- 6242c83: Use a pool of long-lived check workers for playlist `aula check`, so each worker loads the engine and weights once.
- 6c90ed0: Drop the jco `"use components"` line from the generated engine glue. The line is only for browser telemetry and has no effect at run time. Bundlers no longer print a warning about that line when they build `@beff/aula`.
- 4513640: Stop the dts bundler warning about renamed type names. Turn off `--export-referenced-types` in the `@beff/aula` build. The public names on `m` and the types in the package entry stay the same.
- 8fd75ed: `aula check` adds a diy `runStorage` capability (`InMemoryRunStorage`) with typed maps of pure cue-text → G2P values. The duration model and the notes share one pass. The store stays in memory for the process (no clear, no disk). The check text stays the same.
- Updated dependencies [6242c83]
- Updated dependencies [6c90ed0]
- Updated dependencies [4513640]
- Updated dependencies [8fd75ed]
  - @beff/aula@0.13.4

## 0.13.3

### Patch Changes

- 8489122: Batch independent tagger documents in one matrix product on the shared float crate. Each document keeps its own pad and its own tags. Phoneme strings stay the same.
- c62dd0e: Move the shared float math into one crate. The voice engine calls that crate. The tagger loads its floats through that crate. Tags stay the same. Frame counts stay the same. Audio stays the same.
- 79935dc: The duration model and the tagger allocate no heap memory during one inference. A batch of tagger documents uses that same work space. The work space is sized once at load. A batch that does not fit is an error. A product with fewer than 4 rows computes only the real rows. The tagger maxout and the tag scores use the shared product. Those weights are packed once at load. Tags stay the same. Frame counts stay the same. Audio stays the same.
- Updated dependencies [8489122]
- Updated dependencies [c62dd0e]
- Updated dependencies [79935dc]
  - @beff/aula@0.13.3

## 0.13.2

### Patch Changes

- Updated dependencies [da35e1a]
  - @beff/aula@0.13.2

## 0.13.1

### Patch Changes

- e3a16f8: The narrator uses aula-voice 0.2.5. It is the model of 0.2.4, trained 40,000 steps more with a better pitch at the start and the end of each voiced sound. In 0.2.4, the pitch dipped for one or two frames before the voice started, and the narrator made a click (for example, at "engine" in "Inside the Rust engine"). In 0.2.5, the click is softer, and words such as "eight" sound much better. The first narration downloads the new model (approximately 21 MB). The word times change a little.
- 44408c5: The Rust engine owns smooth curves and curve insert.
  `setPointsSmoothly` and the TypeScript curve helpers call the engine.
  The public Manim call `m.bezier` stays in TypeScript.
- f477c2f: The engine gives the time of each say and each embed for `aula script`. The TypeScript copy of the clock is gone.
- 435777c: Make the English part-of-speech tagger in the engine faster. Phonemes stay the same.
- 3a71152: Step 6 of the picture review must leave a written sound-off result (three sentences or fewer per chapter) and mark `PASS` or `FAIL`. A report that only says that the reviewer looked at the sheets is not a pass.
- 3a71152: When many spoken lines change after the pictures exist, run the picture review again.
  A clean `aula check` is not enough after a large rewrite of the words.
- 3a71152: `aula check` warns when a chapter has too few picture changes: more than two spoken lines for each picture, two or more spoken lines with no new picture, or a multi-line still hold that is long in speech.
- 19c41e5: When `aula web` opens a project name that is not in the playlist (a draft that was skipped, a rename, a removal, or an empty playlist), the page shows "This video is not in the playlist" and keeps running. It does not crash.
- 3a71152: RULES.md (Scripts 5 and 6): write one visible change for each spoken idea, put a definition inside the first beat that uses the term, and do not give a full picture to a line that only defines a word and shows no change.
- Updated dependencies [e3a16f8]
- Updated dependencies [b3e1660]
- Updated dependencies [44408c5]
- Updated dependencies [f477c2f]
- Updated dependencies [435777c]
- Updated dependencies [58af772]
- Updated dependencies [3a71152]
- Updated dependencies [3a71152]
- Updated dependencies [19c41e5]
  - @beff/aula@0.13.1

## 0.13.0

### Minor Changes

- 63f4123: **Breaking:** every command except `tokens` needs a `<folder>` argument. There is no cwd default. Old calls that omit the folder fail. Pass `.` for the current folder.

  `preview`, `export`, `bundle`, `script` and `timeline` use the same repository resolver as `check`, `web` and `site`. They accept `--include-drafts`. After filtering, they need exactly one project.

  `<chapter>` is only a chapter id. The value `title` is not a chapter argument. The title card is the first scene of the video. It is not a chapter and it has no chapter id. A `check` or `preview` of the whole project includes the title card.

### Patch Changes

- 009c6dc: `aula check`, `aula web` and `aula site` find the projects in the repository folder. A project folder gives one project. A playlist folder gives the projects in its subfolders. These commands do not check a project with `draft: true` unless you pass `--include-drafts`. For each draft that they skip, they print `skipping <folder> because it is a draft (pass --include-drafts to check it)`. You can run `aula check` on a playlist folder. You do not need a shell loop. If every project is a draft, `aula check` exits with code 0.
- 6bc9e13: Remove the heavy lock from the CLI.
  Commands do not wait for `~/.cache/aula/heavy.lock`.
  Add `check` and `script` to the timing command lists in the CLI README and in the documents.
- 8ae06e3: Rewrite the title and chapter help text in Simplified Technical English.
- Updated dependencies [009c6dc]
- Updated dependencies [6bc9e13]
  - @beff/aula@0.13.0

## 0.12.0

### Minor Changes

- d89e44a: Draft projects: `defineProject({ draft: true })` marks a work-in-progress video in a playlist folder. `aula web` and `aula site` leave it out of the project list, and a check over every project of a folder skips it. A command that names the draft folder still runs on it.

### Patch Changes

- Updated dependencies [d89e44a]
  - @beff/aula@0.12.0

## 0.11.0

### Minor Changes

- 7a194eb: Export `loadEngine` and ship `@beff/aula/vitest` (a Vitest `setupFiles` entry that awaits it) so kit tests can construct Mobjects. Kits.md documents the setup, why it is needed (async wasm load, sync Mobject constructors, no teardown), and the manual `loadEngine` fallback. Paragraph-check tests still use `aula check --json` (the CLI loads the engine).

### Patch Changes

- Updated dependencies [7a194eb]
  - @beff/aula@0.11.0

## 0.10.0

### Minor Changes

- 5b770e8: Each finding of `aula check --json` has a stable `code`. Kit findings (`Finding`, `s.warn`) give their own `code`. Assert on `code` in tests, never on `message`.

### Patch Changes

- Updated dependencies [3797891]
- Updated dependencies [5b770e8]
  - @beff/aula@0.10.0

## 0.9.0

### Minor Changes

- 4fe4f85: Publish only the authoring API. `@beff/aula` has one entry, `.`: `m`, `defineProject`, `defineChapter`, `paragraph`, `say`, `show`, `pronounce`, `embed`, and the types of their arguments. Remove `./run`, `./text` and `./errors`. `@beff/aula-method` exports only `paragraph` and its argument types.

  Delete any engine setup file (`loadEngine` / `initG2p` / `loadTex`). Kit tests use `aula check --json`. The CLI inlines the engine so it no longer depends on the project's `@beff/aula` version. Test a lexicon reading with `aula check --json` (its notes), not `phonemize`.

### Patch Changes

- 0851224: The narrator uses aula-voice 0.2.4. It is the same model as 0.2.2, trained to step 250,000 instead of 150,000. The spectrum of the speech is cleaner: the mel loss goes from 0.2046 to 0.1921, and the STFT loss goes from 0.6538 to 0.6308. The first narration downloads the new model (approximately 21 MB). The word times change: the speech is a little faster.
- c31673b: The narrator weight file uses a content-hashed name (`aula-voice-<hash>.avw`) in `aula site`, `aula web` and the page's early fetch, so the browser's HTTP cache cannot keep an old model after a deploy (#623).
- e6f7286: Docs and the `show: the move has no timing` fix say that each `show` must give its timing, with no default; they drop "usual `25%`", point to one guide in chapters, and give an upgrade search-and-replace (#636).
- Updated dependencies [0851224]
- Updated dependencies [79979e9]
- Updated dependencies [4fe4f85]
- Updated dependencies [e6f7286]
  - @beff/aula@0.9.0

## 0.8.2

### Patch Changes

- a9b868d: The narrator uses aula-voice 0.2.2. It is the model of 0.2.1, trained to step 150,000 instead of 100,000. The training data now has short clips too (aula-voice#111), so the narrator reads short texts better, for example a heading of one word. The first narration downloads the model (about 21 MB). The word times change: the speech is a little slower.
- 073bc23: `aula check` times moves on the narrator's clock and prints the same timing warnings as `aula preview` and the `aula web` terminal; the player no longer shows them under the video (#612).
- 76b1bc3: Remove the build worker's `POST /warnings` channel and the `aula web` warnings endpoint. Timing warnings stay on `aula check` and `aula preview`; the player still does not show them. Static/Pages builds no longer attempt that POST (which GitHub Pages answered with 405 and crashed the app).
- ae6cc46: `aula script` prints a review script with chapter lengths, each spoken beat and on-screen notes from the same timed rows as `aula timeline`. `moves.md` uses that full chapter view so it includes the words of each move (#621).
- df826b2: `aula check` warns when text overlaps a painted shape (a closed or filled region, or an image) unless the text lies fully inside that shape. A caption that sits on a box border is a warning; a label drawn inside its chip is not (#618).
- Updated dependencies [a9b868d]
- Updated dependencies [073bc23]
- Updated dependencies [76b1bc3]
- Updated dependencies [df826b2]
  - @beff/aula@0.8.2

## 0.8.1

### Patch Changes

- 763759f: `aula check` and `aula web` stop with a clear error when the project's installed `@beff/aula` version is not the version the CLI was built with, so a mixed-version setup fails at the first command instead of in the browser (#610).
- bdbfd9a: The narrator uses aula-voice 0.2.1. It is the model of 0.2.0 (arm 23, `convnext-src` head) with the same code, trained to step 100,000 instead of 50,000. The sound is better: mel loss 0.2350 to 0.2184, STFT loss 0.7070 to 0.6785. The first narration downloads the new model (approximately 21 MB) into `~/.cache/aula/models/aula-voice/v0.2.1/`. The word times change: the speech is a little faster.
- Updated dependencies [763759f]
- Updated dependencies [bdbfd9a]
  - @beff/aula@0.8.1

## 0.8.0

### Patch Changes

- 245d322: The narrator uses aula-voice 0.2.0 (run 6, arm 23, `convnext-src` head at step 50,000) on float32 weights. The model learned durations on each token's own sound (aula-voice#81), so aula drops the one-token shift and `FIRST` of #530. Each call still ends 200 ms after its last sound: the last pad holds the silence after the call. Fixes #531. The first narration downloads the new model (approximately 36 MB) into `~/.cache/aula/models/aula-voice/v0.2.0/`. The word times change.
- 245d322: The narrator uses aula-voice 0.2.0's `model.f16-text-fp32.safetensors` (f16 weights with the text side in float32). The engine weight file holds one dtype per tensor; the math stays float32. Durations match the float32 release. Fixes #433.
- Updated dependencies [245d322]
- Updated dependencies [5dd4e3e]
- Updated dependencies [c93a3a7]
- Updated dependencies [789f682]
- Updated dependencies [637beea]
- Updated dependencies [c93a3a7]
- Updated dependencies [854fb13]
- Updated dependencies [245d322]
  - @beff/aula@0.8.0

## 0.7.0

### Patch Changes

- @beff/aula@0.7.0

## 0.6.2

### Patch Changes

- Updated dependencies [4187f0e]
  - @beff/aula@0.6.2

## 0.6.1

### Patch Changes

- 5d7bd89: `config` and `configs` are in aula's pronunciation lexicon, and the G2P reads the past tense of a dictionary word with a doubled consonant (`capped`, `planned`, `dropped`) or with `-ied` (`carried`, `applied`) from its stem. `aula check` no longer gives a "no dictionary has it" note for these words (issue #575).
- f9e6622: Step 5 of `SKILL.md` and the animator brief name `node_modules/@beff/aula/dist/`, where `engine.d.ts` and `manim.d.ts` are in the published package, so an animator that opens the path directly finds them.
- e6594c5: Real-clock `dt` updaters now read per-frame `ValueTracker` (and `ComplexValueTracker`) values during moves instead of only end-of-move values, and Lottie recording now opens and closes dynamic child spans replaced inside real-clock updaters (`become`) during moves. Documented the ambient real-clock stream pattern (pooled dots + animated `ValueTracker`s + fading/draining and removing when finished) in `reference/chapters.md`, `SKILL.md`, and `RULES.md`.
- Updated dependencies [5d7bd89]
- Updated dependencies [e6594c5]
  - @beff/aula@0.6.1

## 0.6.0

### Minor Changes

- c27ccf0: Chapters, `renderScene`, and `aula export` now all run at 60 fps instead of 15 fps (30 fps export), removing stepped motion on 60 Hz displays. In the web app, the build and player now keep only the playing chapter and the next chapter in memory (dropping earlier chapters' Lottie animations and DOM containers while retaining their lengths and narration), keeping browser heap and memory low at 60 fps.
- 180371c: New object `m.Image("pictures/shot.png")`: a picture from a file of the project, an object of the scene that moves, scales, rotates and fades like a shape. PNG, JPEG and WebP are shown as they are, a GIF shows its first frame, and an SVG is a picture. The path is from the chapter file and inside the project folder. `check` reports at the line of the call a file that is missing, outside the project folder, in an unknown format, too large, or whose picture depends on the viewer (an animated WebP, a JPEG with an EXIF rotation, an SVG with text or a script). The picture is an image layer of the chapter's Lottie file, so `aula web`, the site, `preview` and `export` show it, and `aula bundle` and `aula site` carry its file.

### Patch Changes

- Updated dependencies [c27ccf0]
- Updated dependencies [180371c]
  - @beff/aula@0.6.0

## 0.5.1

### Patch Changes

- 511a97e: The Lottie file of a chapter is smaller. The engine leaves out each keyframe that the player draws within a small error (0.01 px for points) without it: a keyframe on the straight line between its neighbours. The first and the last keyframe of a move, the hold keyframes and the keyframes where the encoding changes stay. Calm motion costs about the same at any frame rate, and a fast curve keeps its detail.
- fa9d797: The engine builds the Lottie file of a chapter faster and with much less memory. It writes the file straight to a string, with no tree of values in between, and it reuses the buffers of the frame loop. The files are the same, byte for byte.
- Updated dependencies [511a97e]
- Updated dependencies [fa9d797]
  - @beff/aula@0.5.1

## 0.5.0

### Minor Changes

- f811187: New command `aula site <playlist-folder> <out-folder> [--title <text>] [--base <path>]`: a website of a folder of projects, as plain files for any static host. It copies the folder with the packages that its projects import, and writes the web app set to open that tree, with the narrator's weight file beside the page. The order, the titles and the sections are those of `aula web`. The public website is made with it.
- 40229d8: New row `` embed`note`("clips/demo.mp4") ``: a prepared clip (MP4 or WebM video, WAV or MP3 sound with an optional PNG or JPEG picture) plays between two `say` rows while the narration is silent. `check` reads the file header and reports a bad file at the `embed` line; `script` and `timeline` print each clip with its length; `preview` shows the picture of the clip; `export` lays the video and the sound into the MP4 file with `ffmpeg`; `aula web` and the site play the clip on the audio clock.

### Patch Changes

- eebcfa9: The Lottie file of a chapter has at most one keyframe for each property and each output frame in a run of linear keyframes. Before, a part of a move that the engine compressed to half a frame for each sample kept all of its samples, so a chapter with many moving layers grew about 2 times (and more) above 15 fps.
- Updated dependencies [f811187]
- Updated dependencies [40229d8]
- Updated dependencies [eebcfa9]
  - @beff/aula@0.5.0

## 0.4.3

### Patch Changes

- 2b5d49b: `aula check` no longer warns when more than eight texts are on screen.
- 67afd96: `aula check` no longer warns when a text on screen repeats three words of the narration.
- a56dc17: Remove the rule "Nothing hides from the checks" (Pictures 12) from RULES.md, the blocking item for it in REVIEW.md and the sentence for it in the animator briefs of SKILL.md. It told the author to draw each text in the one way that the checks can count. A viewer reads other texts too (`m.MathTex`, `m.Code`), and a rule built around what the checks see tests the checks, not the picture.
- 0ddd83e: `sources` has one rule: `aula check` warns for each source that is a file path and is not a file. It no longer warns when a paragraph has no sources, `["recap"]` is no longer a special value, and the check that the last paragraph is a recap is removed (the sentence in Scripts 9 stays, with no check). The check read the tag of the paragraph and not what it says, and it passed a recap that adds facts.
- 74ea49b: `aula check` no longer warns when a text on screen has more than three words.
- 4458d98: The only rule for `sources` is that `aula check` warns for a source that is a file path and is not a file. RULES.md (Scripts 2) says that any string is valid in `sources`, and the examples and the videos no longer pass `["recap"]`.
- Updated dependencies [2019c4a]
  - @beff/aula@0.4.3

## 0.4.2

### Patch Changes

- 99abb06: `aula check` no longer warns when a dashed shape has no attribution text near it (issue #524). A word list cannot tell whose view a shape is. Pictures 6, the rule that required the tag, is removed, and the later picture rules are renumbered.
  - @beff/aula@0.4.2

## 0.4.1

### Patch Changes

- Updated dependencies [58f8ec5]
  - @beff/aula@0.4.1

## 0.4.0

### Patch Changes

- Updated dependencies [9018a3d]
  - @beff/aula@0.4.0

## 0.3.1

### Patch Changes

- 4fbb475: The narrator uses aula-voice 0.1.3: run 1 at step 300,000 (stage 3, the end of run 1), in place of 0.1.2 (step 200,000). On the validation set, the mel L1 is 4.8% lower, the STFT loss is 3.6% lower, and the pitch error is 5.2% lower. The first narration downloads the new model (approximately 34 MB) into `~/.cache/aula/models/aula-voice/v0.1.3/`. The word times change a little.
- Updated dependencies [4fbb475]
  - @beff/aula@0.3.1

## 0.3.0

### Minor Changes

- 48f5ad3: The `title` of `defineProject` and the `heading` of `defineChapter` take a plain string or a `say`, so a word there can have `pronounce` (#499). A plain string is the usual form. The cards show the written text, and the narrator speaks the reading. `aula check` gives the errors of a `pronounce` of the title or of a heading at the line of its `say`. `say` returns the new type `SayRow`, and `checkTitle` gives the problems of the title. The method skill says when to use a `say` in a title or a heading.
- ecfa62a: `aula check` prints a note for each word of the narration whose reading is not clear. A word is unknown when no dictionary has it, so eSpeak NG guesses its phonemes (`Lottie`, `Kolmogorov`, `rateFunc`). A word is ambiguous when the context decides its reading and aula's lexicon gives it one reading (`sin`, `cos`, `GB` alone, `*` alone, a time such as `3:00`). A note is one line with the reading that the narrator uses now, the number of uses and the place of the first use. It is not an error or a warning: the counts and the exit code do not change. A word that `pronounce` or the project lexicon decides has no note. `aula check --json` prints the counts, the findings and the notes as one JSON object. `unclearWords` of `@beff/aula/text` gives the words of one text.

### Patch Changes

- af5d7d4: The word times use word numbers, not character places. The engine gives the narrator the words of each cue, and the narrator gives the start of each word. A move now starts on the first word of its `say` also after an emoji or a maths letter such as `𝑥` (#488). A `pronounce` word keeps its time on the written word in all cases. `aula check` gives an error at a `say` whose text has misaki's inline form `[word](/phonemes/)`, because the narrator would read it as phonemes (#492): use `pronounce` to give a word a reading. In `@beff/aula/text`, a script cue has `words` in place of `spoken`, a speech gives `starts` in place of words with places, a narration word has no `char`, and `words(text)` gives the words of a text.
- Updated dependencies [48f5ad3]
- Updated dependencies [ecfa62a]
- Updated dependencies [af5d7d4]
  - @beff/aula@0.3.0

## 0.2.0

### Minor Changes

- 386f408: The project lexicon (`defineProject({ lexicon })`) now applies to the title of the project and to the heading of each chapter, as it applies to each `say`. Before, the narrator read a word of the lexicon in one way in a `say` and in another way in a heading. The title card and the chapter cards show the written words, and the word times stay on the written words. The title and the headings take no `pronounce`: a word that needs a reading there goes in the project lexicon. `narrationScript` of `@beff/aula/text` now takes the project (or `{ title, lexicon }`) in place of the title: `narrationScript(project, texts)`.
- 5eecd91: `defineProject` has a new field, `lexicon`. It is a plain object: each key is a written word, and each value is a reading, the same object that `pronounce` takes (`{ say: "…" }` or `{ phonemes: "…" }`). The narrator speaks the reading at each use of the word in a `say`, in every chapter. The screen, the word times and `aula script` show the written word. The match is the whole word, with marks around it and a possessive (`(aula)`, `aula's`). The case must be the same, but a key that starts with a lowercase letter also matches the word with a capital first letter. For each word, the first that has it gives the reading: `pronounce`, then the project lexicon, then aula's own lexicon, then misaki and eSpeak NG. A kit can export a `lexicon` object, and a project spreads it into its own. `phonemize` of `@beff/aula/text` takes an optional lexicon. `aula check` gives an error at the `defineProject` call when a key is not one word, when a `say` reading is empty, or when a phoneme is not in Kokoro's token table.
- c9d2958: A `say` can tell the narrator how to read one word. Write `pronounce(written, reading)` inside the template: `` say`The file is 4 ${pronounce("GB", { say: "gigabytes" })}.`  ``. The screen, the word times and `aula script` show the written word. The narrator speaks the reading: `{ say: "…" }` is plain text, and `{ phonemes: "…" }` is phonemes from Kokoro's token table. `aula check` gives an error when a phoneme is not in the token table, or when the written part is not one word. Every other `${…}` in a row text is still an error. Use `pronounce` only for a word whose reading changes with the context.

### Patch Changes

- 1d77bda: The narrator uses aula-voice 0.1.2: run 1 at step 200,000 (stage 2), in place of 0.1.1 (step 100,000). On the validation set, the mel L1 is 8.5% lower, the STFT loss is 7.6% lower, and the pitch error is 9% lower. The first narration downloads the new model (approximately 34 MB) into `~/.cache/aula/models/aula-voice/v0.1.2/`. The word times change a little.
- Updated dependencies [1d77bda]
- Updated dependencies [386f408]
- Updated dependencies [5eecd91]
- Updated dependencies [c9d2958]
  - @beff/aula@0.2.0

## 0.1.1

### Patch Changes

- 04d359c: The estimate of the narration length is now 16.7 characters a second, the rate of the aula-voice narrator. Before, it was 17.4, the rate of Kokoro. The web app uses the estimate for the length of a chapter until the chapter is narrated.

  The docs say what the code does: the web app keeps no narration after an edit, `aula tokens` downloads nothing and uses misaki's G2P, and the skill says that `aula web` builds the video again when a file changes.

- 3093640: A playlist: the folder names set the order of the videos, and the web app numbers them.

  - A folder name can start with an order prefix: digits and a hyphen (`01-`, `20-`). The videos are sorted by the number of the prefix, then by the name. A folder with no prefix comes last, in name order.
  - The prefix is not part of the name of the project: `01-from-request-to-video/` is `from-request-to-video`, in `aula check`, in the web app and in the zip name. Two projects with the same name are an error that names the two folders.
  - A folder with no `index.ts` whose subfolders have `index.ts` is a section. The web app shows its name as a heading above its videos. The search goes one level deep, and it skips `node_modules` and the folders whose name starts with `.`.
  - The list of videos is numbered: "1. From Request to Video". At the end of a video, a "Next" button chooses the next video. It does not start alone.
  - A folder that has `index.ts` is one project. The web app no longer lists the projects of its subfolders.
  - SKILL.md tells agents to give a video of a set the next free order prefix, and not to write a number in the title.

- Updated dependencies [b9aea98]
- Updated dependencies [04d359c]
- Updated dependencies [7b585b9]
- Updated dependencies [ed68588]
- Updated dependencies [a193868]
- Updated dependencies [ee2d6a5]
- Updated dependencies [e5cb8dc]
- Updated dependencies [db72c7a]
- Updated dependencies [08f5f7d]
  - @beff/aula@0.1.1

## 0.1.0

### Minor Changes

- 6a79678: The first release of aula on npm. aula is the tool that a coding agent uses to make narrated explainer videos. There are three packages, and they always have the same version:

  - `@beff/aula`: the engine. Chapters and kits import it.
  - `@beff/aula-cli`: the `aula` command. It is one bundle, with the narration, the project bundler and the web app.
  - `@beff/aula-method`: the method. `SKILL.md` has the production steps, `RULES.md` the rules, `REVIEW.md` the review rubric, and `paragraph` the checks of the rules that a program can check.

  The packages need Node 24. They have no native dependency and no install script.

- 6a79678: `@beff/aula-method` is one way to make a narrated explainer video with aula. The core packages never import it.

  - `SKILL.md`: the production steps and a brief for each role (writer, animator, reviewers).
  - `RULES.md`: the rules for scripts, storyboards and pictures. `REVIEW.md`: the review rubric.
  - `` paragraph`mechanism`({ sources }, check?) ``: the checks of the rules that a program can check. Each paragraph has its sources (each path must be a file) and its mechanism. A text on screen has at most three words and does not repeat the narration. A dashed shape has an attribution text near it. About eight labels on screen at most. The video ends with a recap paragraph. A kit adds its own checks with `check`.

### Patch Changes

- 6a79678: The narrator is aula-voice, in the CLI and in the web app. aula-voice is Kokoro v1.0's British English female voice `bf_emma`, distilled into a small model (approximately 8.4 million parameters) that gives a duration for each token. It runs on aula's engine (aula-tts, in the engine's WebAssembly component), with misaki's British G2P as its text front end. The narration needs only Node: no Python and no native code.

  - The model is the release v0.1.1 of aula-voice, pinned by URL, size and SHA-256. The npm package has no model file. The first command that narrates or times a video downloads the model (approximately 34 MB) into `~/.cache/aula/models/aula-voice/`, checks the SHA-256 of each file, and makes the engine's weight file. `aula web` serves the weight file from this cache. The GitHub Pages build puts it in the site. The model card of the release has the licenses of the model and of its training data, and the attribution.
  - The word times come from the model's own durations. `preview` and `timeline` use these durations as their clock, with no audio. The CLI and the browser run the same model call, so they give the same word times.
  - A cue is spoken in calls of at most 250 tokens (about 15 seconds), cut at its sentences first.
  - The model has no noise input: the same text gives the same audio on every run.

- Updated dependencies [6a79678]
- Updated dependencies [6a79678]
- Updated dependencies [6a79678]
- Updated dependencies [6a79678]
- Updated dependencies [6a79678]
  - @beff/aula@0.1.0
