# @beff/aula-cli

## 0.64.1

### Patch Changes

- The same program as 0.64.0. npm did not make the package `@beff/aula-cli-linux-x64` of 0.64.0 available, so that version does not install on Linux x64.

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

- 0a57aab: A config file of an aula-cloud server that has `canAutoJoin` gets an error that says where this setting is.

  **Before:** the error said only that the field is unknown.

  **Now:** `only the page Settings of the Install Admin Panel has canAutoJoin`, as for each other setting of that page.

- 545c819: The captions, the titles and the paragraph slides have one line break, and the captions use the clock of the picture.

  - With no voice, a caption changes at the same time as the picture. **Before:** each word of a paragraph had the same length in the captions. **Now:** a long word and a comma are longer, as for the moves.
  - In a small player and on a paragraph slide, the last two lines of a text break at the best place where both fit: after a comma, a semicolon, a colon, a dash or the end of a sentence, then before a verb, then before a small word such as "of". The lines before them are full, as before. **Before:** `The / bright half of the Moon must face the Sun.` **Now:** `The bright half of the Moon / must face the Sun.` The number of lines is the same.
  - Each sign that can be before a number (`<`, `≤`, `>`, `≥`, `≈`, `~`, `±`, `+`, `−` and the hyphen) can also be before each price and each quantity: `≤$5` has the readings "at most five dollar" and "at most five dollars", and the Spanish `~20 €` is "cerca de veinte euros". **Before:** they were an error with no readings.
  - In English, `50¢` asks the author, as `$5` does: "fifty cent" (a 50¢ stamp) or "fifty cents". **Before:** the voice always said "fifty cents".

- a176294: An aula-cloud install lets each cache keep each file at `/aula-cdn/<key>`, as aula's CDN does.

  **Before:** a file whose name has no hash got `Cache-Control: private, no-store`, so a browser downloaded it each time. These are the voices, the music and the license texts of older versions of aula.

  **Now:** each file of the CDN gets `Cache-Control: public, max-age=31536000, immutable`.

- 0cfa26f: **Before:** George, the English voice of aula, was even from sentence to sentence but calm, and he often stopped between two words when a vowel meets a vowel, as in "the object" (aula-voice v0.0.25-george).

  **Now:** he is more energetic: his pitch moves more, and he speaks a little higher and about 4% faster. He goes from one word to the next with fewer stops (aula-voice v0.0.27-george). The loudness and the brightness stay even.

- d7a778f: The line `Length:` of `aula timeline` writes the length of the intro in the same form as each other length.

  **Before:** `Length: 4 min 12 s (intro 12 s)`, and `(intro 75 s)` for an intro of more than a minute.

  **Now:** `Length: 4 min 12 s (intro 12.4 s)`, and `(intro 1 min 15 s)`.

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

- 15f0d16: - The error screen of a file that does not load in a card of aula-cloud has the HTTP status, as on each other page: `HTTP 403`. Before, it also had the text of the server.
  - The light of the camera is drawn in one way, with or without a focus. A light with no focus changes by 2 of 255 steps or less.
  - In `aula build --prebuilt`, `aula build-cloud` and `aula export`, when nobody speaks the card of a chapter, the music of the chapter before it goes down at the first word or clip of that chapter, also when a wait comes before it. Before, the build did not count a wait or a clip, and the player that speaks in the browser did not count a clip.
- 20e1a13: The step that writes a text as words and the model that reads its sounds use one function for a letter and its mark. The voices of aula use one function for the logarithm of one number.

  | What                                                                        | Before                                                                          | Now                                                                                                  |
  | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
  | A word that aula does not know, with `š` as two characters (`s` and U+030C) | No warning `sound-unclear`, because the model did not join these two characters | The warning `sound-unclear`                                                                          |
  | The logarithm of a number in the voices of aula                             | Two functions, with a different last bit for some numbers                       | `libm::logf`. The lengths of five measured sentences are the same, and their samples change a little |

## 0.63.0

### Minor Changes

- e066bb3: `aula check` finds a word that can be a name or another word at each place where its capital letter does not say which one.

  **Before:** the warning `sound-unclear` was only for the first word of a sentence, such as "Lee llegó tarde."

  **Now:** it is also for a word after a colon, a dash (`—`) or an opening quotation mark, such as "Ana pregunta: Lee llegó tarde.", and for each word of a heading or a title where each word has a capital letter, such as "How to Polish the Table".

- d5b5892: aula reads a dash beside a quotation mark (`gone—"never shall"`), and says the same file endings in each language.

  **Before:** a dash with no spaces and a mark beside it, such as `gone—"never` or `fact!—that`, was a `say-unclear` error. In Portuguese and Spanish, aula had no sounds for some file endings that it knew in English: "data.csv" and "index.jsx" were not said as their letters.

  **Now:** a dash can have a quotation mark, a bracket or another mark at each side, and it is a pause. Each file ending has its sounds in the three languages, "csv", "html", "php", "sql" and "xml" too.

- 72126c7: **One install of aula-cloud can have projects in English, Brazilian Portuguese and Spanish.**

  **Before:** an install had one language for all its projects, `videoLanguage` of its config, and it could only be `en`. The build of a project in another language failed.

  **Now:** each project has the language of its `aula.json`, as on your computer. Nobody sets a language in aula-cloud.

  - Remove `videoLanguage` from `aula-cloud-bff.jsonc`: the frontend server does not start with it.
  - The MCP tool `voices` gives the voices of all the languages, and each one has its language.
  - `aula build-cloud` has no option `--language`.

- 7ab6289: A rule of the text step gives all its readings, and one function decides.

  **Before:** the rules for numbers, dates and signs had an order, and the first one that read a text won. `v2` was "v two", with no word about "version two". `1024-byte` was an error with no line to copy.

  **Now:** no rule comes before another one. When the rules that match a text have one reading, aula says it. When they have more, `aula check` stops with `say-unclear` and a line to copy for each one:

  - `v2` is "v two" or "version two".
  - `1024-byte` and `1024–2048 bytes` have the words of the year and those of the quantity.
  - `km` before a dash with no spaces (`5 km—and`) is an error. It was said as the word "km".
  - `2/13/2020` is said in English, because only one of the two dates exists.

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

- 1ad6100: aula says "a 16 bit format" and "a man-o'-war" as they are written.

  **Before:** in "a 16 bit format", aula took the word "bit" for the sign of a unit and said "sixteen bits format". It did the same with "mol" in Portuguese and Spanish, and it refused "5 bar". It also refused "man-o'-war", "Will-o'-the-wisp" and "rock-'n'-roll".

  **Now:** when the text has the name of a unit, and not a sign, the name stays as it is: "16 bit" is "sixteen bit", and "16 bits" is "sixteen bits". A sign still gets its word: "a 16 GB stick" is "a sixteen gigabyte stick". A word can have a hyphen and an apostrophe side by side.

- 980f50f: **Before:** aula read some formulas aloud, and a word beside one letter could become mathematics: "No es tan a menudo" was spoken "No es tangente a menudo".

  **Now:** a word is always itself, and aula does not read mathematics or chemistry. A formula in a `say` is the error `say-unclear`: `y = 3x + 2`, `x²`, `f(x)`, `H₂O`, `10²³`. Write the words ("x squared"), or keep one written word in the captions with `pronounce`. Numbers are read as before, with a sign (`~40`, `12×`), a fraction (`½`) or a unit (`9.81 m/s²`), and so is a Greek letter alone (`π`).

  - A text with a sign as in a formula is an error too: for `Ctrl+C`, write "Control C".
  - A hyphen or an en dash between spaces is an error too. Write `—` for a pause, and `10–20` for a range.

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

- 9b9f478: **A chapter card that nobody speaks now stays as long as the voice would need to say its text.**

  **Before:** each silent card had 1.4 seconds, for a heading of one word and for one of eight words.

  **Now:** a silent card has 0.8 seconds, in which it comes in, plus the predicted length of the speech of its text. The first word still comes 1.1 seconds after that. aula predicts the length with its own voice, for each narrator, and makes no sound.

  - `heading.end` of a card of a project has the new time.
  - A video with silent cards gets longer.

- 2cce537: A chapter title that is too wide for one line is now cut into two lines, with the rule that cuts the captions.

  **Before:** the card had each title on one line. "Una petición se convierte en un video" went from one side of the frame to the other, and a longer title got smaller.

  **Now:** a title that is wider than two thirds of the frame is in two lines, at the full size: "Una petición / se convierte en un video". The card of the intro does the same. A title that is too long for two lines gets smaller. A card of your own does not change.

  `m.chapterCard` takes the language as its last argument: `m.chapterCard(title, kicker, heading.theme, heading.language)`.

- df8ea5c: aula-cloud pushes the git repository of a project to GitHub, to GitLab or to the two after each change.

  **Before:** the repository of a project was only in aula-cloud.

  **Now:** an organization admin makes a copy in **Settings** of the project, section **Copies**. aula-cloud makes a deploy key for it, and then pushes `main`, the drafts and their archive after each push, publish and close. When a host refuses a push, the page shows its text and the button **Copy now**.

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

- db0c744: aula-cloud: the activity, the narration, the people and the settings of an organization, and the Install Admin Panel, are in the language of the person: English, Portuguese or Spanish.
- 704c19b: **In aula-cloud, a person has a page Settings, with the language of the player, the appearance and code mode.**

  **Before:** the controls of the player were in the language of the video. Appearance and Code mode were in the profile menu.

  **Now:** the profile menu has **Settings**. The page has **Language** (English, Português or Español), **Appearance** and **Code mode**, and each choice is saved at once. They are no longer in the menu. Only the person sees the page. The first sign-in takes the language of the browser, or English when aula does not have it.

  - The controls of the player have the language of the person on the page of a video, in an embed and in the card of a chat. With no sign-in, they have the language of the browser.
  - The voice, the captions and the text of a video stay in the language of the video.

- 480095e: aula-cloud shows the page of a project, its settings, its drafts and the page of a draft in the language of the person. The page where a person lets an app use aula-cloud no longer speaks of a name when the app gave none.
- 211f576: aula-cloud shows why it refused something, the error page, the page where a person lets an app use aula-cloud, and the steps and prompts for an agent in the language of the person. An address that does not exist now opens the error page, also when a person types it.
- 8a12d7d: In aula-cloud, the runs, the downloads, the code, the commits, the titles of the browser tabs and the error screen are now in the language of the person. Each page of the web app is in English, Portuguese or Spanish. The logs and the errors of a build stay in English.
- 5ae1cc8: The player and `@beff/aula-voice` give their sound to an audio element of the browser, and not to Web Audio. On a busy computer, the sound in Firefox has fewer gaps: about a fifth in our measure, but not 0. The media keys of the computer pause and play the video. A call pauses it, and a click or the play key plays on.
- be50e02: The player has two more speeds: 2.5× and 3×. While the menu of the player is open, a click or a tap beside it in the player only closes the menu: it does not pause the video or press a button.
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

- cd0adb2: aula-cloud shows the page around a video, the issues, the comments and the published versions in the language of the person.
- 4298c02: aula-cloud: the top bar, the profile menu, Settings and the home pages are in the language of the person, English, Portuguese or Spanish. With no sign-in, they are in the language of the browser.

### Patch Changes

- e44ab87: Say captions in the help of `aula export` and in the method docs.

  **Before:** they said "subtitle track" for the caption track of the MP4 file.

  **Now:** they say "caption track".

- a260a7c: aula-cloud: in a chat, the card of each video has one button, **Full player**, which opens the page of the video. Before, the card of an open draft had the button **Review and publish**, which opened the page of the draft. The aula button in the player of the card opens the same page as the button. The page of a video of an open draft has the button **Review and publish**, as before. When a video could not be prepared, the card says to ask the agent to look at the draft.
- 4a6415b: The player gives its sound to the browser with the type `fLaC`, the registered name of the codec, and not `flac`. Safari refuses `flac`, so each video stopped there with the error "NotSupportedError: The operation is not supported."
- e16c486: **Before:** the pitch, the loudness and the brightness of George, the English voice of aula, changed from a sentence to the next one. A paragraph sounded like takes of different days (aula-voice v0.0.24-george).

  **Now:** they change less: the brightness by about half, the loudness by a third (aula-voice v0.0.25-george). George also sounds calmer.

- b41fd8d: **Before:** in the speech of Jorge, the Spanish voice of aula, the pitch level of a whole sentence moved a little from one sentence to the next (aula-voice v0.0.2-jorge).

  **Now:** each sentence of a kind has the same pitch level, for short and long sentences, and the melody inside the sentence stays (aula-voice v0.0.3-jorge). His voice file has the same size. aula makes the Spanish speech again one time.

- aa3cce8: **Before:** Jorge, the Spanish voice of aula, said "ll" and "y" as most of Latin America does: "calle" was `ˈkaʝe` (aula-voice v0.0.3-jorge).

  **Now:** he says them as in Buenos Aires, with "sh": "calle" is `ˈkaʃe`, and "yo" is `ˈʃo`. "hielo" stays `ˈʝelo` (aula-voice v0.0.4-jorge). In your own readings for Spanish (`lexicon`, `pronounce`), write `ʃ` for "ll" and "y".

- 08fbde5: The sound of the player never tells the browser that it ends: one second of silence follows its last piece. In WebKit, sound that comes after the end now plays each time. The sound also goes to another place without a pause, so WebKit does not stop it there.
- 1f80759: The sound plays in Safari. Each frame of its FLAC now has the same size, and the header says this size. Safari refused the old header, so each video stopped there with the error "The browser cannot play the sound".
- aa81c07: A seek no longer pauses a sound that starts, so in WebKit the sound does not stay stopped after it. A play waits for the next piece when less than 0.25 seconds of sound is ready.
- 9eb4b02: **Before:** the player moved its position only in an animation frame, and a browser gives none to a hidden tab. So when a person went to another tab, the player asked for no more sound, and the sound stopped after about 60 seconds.

  **Now:** the sound moves the position. The audio element tells its time about four times a second, also in a hidden tab, and the player then asks for more sound. An animation frame only draws. The video plays to its end in the background.

- b8c50bd: The line `fix:` of the warning `sound-unclear` says that the warning comes from aula, whatever the narrator is, and why it is a good idea to give the sounds of the word.

  **Before:** "listen to it with aula speak, then give its right sounds with pronounce or in the video lexicon"

  **Now:** "aula gives this warning whatever the narrator is, and a word that is hard for aula is usually hard for other voices too: listen to it with aula speak, then give its right sounds with pronounce or in the video lexicon, and each voice is likely to say it right the first time"

- 29e71e9: `aula preview` draws the card of each chapter, and `aula timeline` lists it:

  - `aula preview` writes `stills/card.png` for each chapter, and the sheet of the stills has it. Before, only the title card of the video had a still.
  - `aula timeline` prints the card as the first row of a chapter: `4    0.0s Double the side (card)`.
  - The still of a card with a short heading shows the card after it came in, not in the middle of its fade.

## 0.62.1

### Patch Changes

- 70e0357: aula-cloud writes a script in each page of a player that says that the page runs, and shows an error when this message does not come.

  **Before:** when a browser refused the frame of a player, the card in a chat and the page of a video had an empty box.

  **Now:** the page of the player that aula-cloud sends says `aula-started` when it runs. When the message does not come in 10 seconds, the box says that the video did not start, and what to do. A player that starts later takes the place of the error.

- da5b94e: **Before:** a short sentence of George, the English voice of aula, was often much higher than the sentences around it (aula-voice v0.0.23-george). In four lessons, 28 of 286 sentences jumped by more than 1.5 semitones.

  **Now:** 4 of the 286 sentences jump (aula-voice v0.0.24-george). George learns from takes that all have the exact level of their kind of sentence. The melody inside a sentence stays. His voice file has the same size. aula makes the English speech again one time.

- b47ccbe: The pace of a chapter is one Rust type, `Pace` of `aula-timing`.

  **Before:** `aula-check` had a second type for the same numbers, and computed the words a minute, the share of the silence and the mean length of a shot again.

  **Now:** the drawing of a chapter and the sum of a video fill these three numbers, and each command reads them. No output changes.

- 9f4c845: The plan of `aula preview` is in `aula-runtime`, and no longer in `aula-check`.

  **Before:** the crate of the checks also decided which pictures `aula preview` draws and on which contact sheets, and it had a second form of the timeline of a drawn chapter for this.

  **Now:** the crate that runs the commands has this plan, and reads the same timeline as `aula build`. No output changes.

- 7ba08be: Each tool of the MCP server of aula-cloud refuses an argument that it does not have.

  **Before:** a tool dropped an argument that it did not know, with no message. An agent that called `export` with `narator` in place of `narrator` got the video with the first voice.

  **Now:** the tool gives an error with the name of the wrong argument and the arguments that the tool has. The schema of each tool also says that it takes no other argument.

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

- a4252bb: aula-cloud has no invitations: an organization admin adds a person who has an account.

  **Before:** an admin invited an email. It waited in its own table until the first sign-in, and an admin could cancel it.

  **Now:** the person signs in one time, and then an admin adds them with **Add person** on the page **People**. They are a member at once. The field suggests the emails of the people of the install.

- 65f423d: The player opens the next video by itself, as YouTube does.

  **Before:** at the end of a video, the player showed the next video and waited for a click.

  **Now:** the end screen counts down 10 seconds, and then the next video plays. **Play now** opens it at once, and **Cancel** stops the countdown. A switch next to the captions button turns the autoplay off. The browser keeps that choice for all videos.

  In aula-cloud, a next video that does not load no longer replaces the video that a person watches with an error.

- 1b96645: A build of aula-cloud belongs to a commit, and no longer to a draft.

  **Before:** aula-cloud refused a push when its newest commit was already in another draft.

  **Now:** two drafts can have the same commit, and they use its one build. The address of the page of a commit has the branch: `commits/<branch>/<commit>`.

- b213533: **Before:** George, the English voice of aula, learned the average of all his takes of a sentence. The level of his pitch jumped from one sentence to the next (aula-voice v0.0.22-george).

  **Now:** he learns from chosen takes: those near the normal level of that kind of sentence, and of these the ones with the widest pitch. He keeps one level from sentence to sentence, and moves more inside a sentence (aula-voice v0.0.23-george). His voice file has the same size. aula makes the English speech again one time.

- cea463f: aula-cloud: the home page `/` shows the projects and the videos of each organization.

  **Before:** the page was a list of the names of the organizations.

  **Now:** each organization has a section with its 3 newest projects, and each project has a row with the pictures of its first 8 videos. A person opens an organization, a project or a video from there.

- e32f383: **Before:** each sentence of Jorge, the Spanish voice of aula, was one random take of the pitch, the rhythm and the loudness. The level of his pitch jumped from one sentence to the next (aula-voice v0.0.1-jorge).

  **Now:** he learned from chosen takes, as George did: those near the normal level of that kind of sentence, and of these the ones with the widest pitch. He keeps one level from sentence to sentence (aula-voice v0.0.2-jorge). His voice file has the same size. aula makes the Spanish speech again one time.

- b891db2: The Markdown of a video and `llms.txt` keep each character of the text.

  **Before:** a Markdown reader did not show the `<T>` of `Vec<T>`, and showed `&lt;` as `<`.

  **Now:** it shows the text as the author wrote it. The same is true for a text that starts with `---`, and for a text with a line break.

- 10cca09: In aula-cloud, a click on the next video at the end of a video plays it. The open player plays it, and the page around the player changes to that of the next video. Before, the page of the next video opened with the video paused.
- 8bc3e54: The player deletes the older versions of a voice.

  **Before:** the browser kept each version of a voice file that a person downloaded, about 30 MB each.

  **Now:** when a new version of a file is there, the older ones go.

- beddc36: `alignOnBorder` and `shiftOntoScreen` stop at the top of the band of the notice. **Before:** they moved an object to the bottom edge of the frame, and the notice of the video could cover it. **Now:** they use the same bottom edge as `toEdge` and `toCorner`.
- 9f23404: Two `aula` programs download a voice or music file one time.

  **Before:** two `aula` programs that started with an empty asset cache both downloaded the same file, for example the 30 MB of a voice.

  **Now:** one of them downloads the file, and the other one waits for it. When the first one stops, the other one downloads the file.

- 0de45d9: The engine has each function one time, and the types of `@beff/aula` lose the records that no video can use.

  **Before:** the engine had a second function for some work that another one does, for example for the left edge of an object. The types of `@beff/aula` also had the timeline of a whole video, which only the tests of aula made.

  **Now:** these types are gone: `TimedVideo`, `VideoChapter`, `VideoCue`, `VideoClip`, `CaptionWord`, `SceneParts` and `SceneData`. `CaptionBlock` has no `from` and no `to`. All that a video calls stays: `getLeft`, `scale`, `rotate`, `Uncreate` and the others. The pictures, the sound and the files of a video do not change.

- 2a7c896: The site list of `aula build` (`site-<hash>.json`) no longer has the field `mix`. Each site had the same values in it. The player now has the values itself, so the music sounds the same. The setting **Music** of the player stays.
- 88b0136: `aula build` speaks only the sentences that changed.

  **Before:** when one sentence of a paragraph changed, a build with no `--prebuilt` spoke all the sentences of the paragraph again. A new pause between the sentences did the same, and a build that stopped in the middle of a paragraph lost the sentences that it finished.

  **Now:** a change of one sentence speaks one sentence, a new pause speaks none, and a build that stops keeps each sentence that it finished. After a build with `--prebuilt`, a build without it speaks no sentence again. The times and the loudness of a video are the same as before.

- ead3361: The types of `@beff/aula` have only what an author calls.

  **Before:** they also had the functions with which the `aula` program loads, checks and draws a video. A video could import them, but only the program can use them.

  **Now:** these 22 values are gone: `isAulaChapter`, `noticeText`, `resolveChapters`, `resolveVideo`, `invalidDrawing`, `isAulaDrawing`, `checkChapter`, `checkFonts`, `checkLexicon`, `readChapter`, `renderChapter`, `renderScene`, `traceScene`, `exampleCards`, `renderDrawing`, `withProjectFonts`, `videoRun`, `projectFindings`, `playlistFindings`, `rulesOf`, `themePartProblems` and `badPart`.

  All the types stay. These values stay too: `m`, `AulaChapter`, `AulaDrawing`, `embed`, `paragraph`, `pronounce`, `say`, `show`, `tagText`, `endsSentence`, `matchesGlob`, `TRACKS` and `NOTICE_BAND_SHARE`.

- c43ee7a: The player shows the playlist of the video.

  **Before:** the player did not show that a video is in a playlist. The space below the chapters was empty.

  **Now:** the videos of the playlist are below the chapters, with the position of the video, such as "3 of 12". A click plays a video in the open player. On a phone, a row below the title has the position, and it opens the list. It is the same on a site of `aula build` and in aula-cloud.

- 26c8ae6: aula-cloud: the red button of a dialog that archives or removes something is readable in dark mode.

  **Before:** it had white text on light pink, a contrast of 1.7:1.

  **Now:** it has white text on dark red in the two modes, a contrast of 6.5:1.

- 20f0d4c: **Before:** a key or a click on the seek bar started from the last value that the bar had, which was up to one second old. So a click just behind the position could do nothing, and End just after **Watch again** played the video from its start.

  **Now:** each key starts from the position of the player, and each click goes to the place that the label of the bar names.

- 567366e: The error of a file that is too large rounds its size up.

  **Before:** a picture some bytes over the limit gave `"huge.png" is 10.0 MB, and the limit is 10.0 MB`.

  **Now:** it gives `"huge.png" is 10.1 MB, and the limit is 10.0 MB`. The same is true for a font, a clip and the picture of a sound.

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

- 309dece: aula-cloud: an install admin changes the owner of an organization. The page **Organizations** of the Install Admin Panel shows the owner of each organization, in a picker with all the people of the install. The new owner joins the organization if they are not a member, and the old owner becomes an admin. The activity of the install has each change.

## 0.60.0

### Minor Changes

- d122595: **Before:** at the end of a video, the player shows the last picture of the video. Its article ends after the last section, and its slides end at the last paragraph.

  **Now:** the player shows the next video at the end, with its picture, its number and its title. All of it is a link. The article has it after the last section, and the slides have it as one more slide.

  - After the last video of a playlist comes the first video of the next playlist, with the title of that playlist. After the last playlist comes the first one.
  - After the last video of the only playlist, the player shows a message: "Congratulations! That was the last video of" the playlist.
  - At the end, the play button is "Watch again".
  - No video starts by itself. An embed and the page of an unlisted project for a person with no sign-in show nothing at the end.

- c5dd99a: aula-cloud: each dialog with a form starts in its field, and shows each error at its field.

  **Before:** Rename of a draft did not start in its field. A name with only spaces closed the dialog with no message. An empty name, and an empty text of an issue or of a comment, showed a message of the browser.

  **Now:** Rename starts in its field. An empty name and an empty text show why at the field, and the dialog stays open.

- 2a37d87: aula-cloud: the home page always lists the organizations, the whole row of one opens it, and the bar gives the full name of what it cuts.

  **Before:** The home page `/` sent a person with one organization to it, when nobody can make organizations. In "Your organizations", only the name was a link. The bar cut the long name of a project, a draft or a version with "…", and nothing showed the full name.

  **Now:** The home page `/` is "Your organizations" for each person, also with one organization. A click at each place of a row opens the organization. The mouse over a name in the bar shows all of it. "Raw log" and "Open your connectors" have the icon of a link that opens a new tab. The links in a text to a page have one look.

- 74dc465: aula-cloud: the pages of an organization have one frame, and each title is a heading.

  **Before:** On a phone, the button of the pages People and Narration was beside the title. The titles "Changes" and "Code changes", and the title of the page that allows an app, were plain text for a screen reader.

  **Now:** On a phone, the buttons are below the title on each page of an organization. A screen reader finds each title as a heading.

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

- 6fb855d: aula-cloud: a select that saves at once shows the choice while it saves, and Retry removes its old error.

  **Before:** The select of the role of a person showed the old role until the answer came, and it took a second choice. Nothing showed when the server refused the new role of an invited person. The error of Retry stayed during the next try.

  **Now:** The role, the visibility of a project and the role of everyone who signs in stay on the choice until the answer comes, and they take no second choice. When the server refuses the new role of an invited person, the row shows the saved role and the error. The error of Retry goes away when the next try starts. A screen reader reads what the visibility of a project means at its select.

- dcb4885: `aula export` keeps the text between `<` and `>` in the subtitles of the MP4 file.

  **Before:** The subtitle track lost such a text: "A Vec<T> holds it." showed as "A Vec holds it.", and "So a < b and c > d." as "So a d.". The captions of the player were right.

  **Now:** The subtitles have all the words of the narration.

- 86c55c6: aula-cloud: the logo opens the list of the organizations on each page, and Activity and Narration have a link only on a name that has a page.

  **Before:** On a page of an organization, the logo opened the projects of that organization. Beside it was the link "Your organizations", but only when people can make organizations. In Activity and in the sentences of Narration, a row that opened a page looked almost the same as a row that did not.

  **Now:** The logo opens `/` on each page, and the bar has no link "Your organizations". **Home** on an error page opens `/` too. In Activity, the link is the name of the project, the draft, the video, the download or the run. In Narration, it is the name in the column From. The rest of the row opens nothing, and a name with no page is plain text.

- cadc440: aula-cloud: each time on a page is in the time zone of the person.

  **Before:** The pages of a draft, its revisions, the history, the issues and the comments showed the time in UTC, and did not say so. The page of a commit showed the time of the person. So one push had two different hours. The lists of the drafts and of the downloads showed "2 h ago", which got old on an open page. A day of last year looked like a day of this year.

  **Now:** Each page shows the time of the person: `Today, 14:05`, `Yesterday, 14:05` or `18 Dec, 14:05`. A day of another year has its year. The mouse over a time shows it in UTC. The lists of the drafts and of the downloads have the time below the person.

### Patch Changes

- 07f3688: aula-cloud: the card of a video in a chat plays in Safari.

  **Before:** the box of the video stayed empty: Safari refused the frame of the player, because of the security policy of the chat.

  **Now:** the card shows the player and plays the video, as in the other browsers.

- 55b29a0: `aula timeline` gives the second where a clip of `embed` starts in the video.

  Before: the second was about 0.15 s late. The command calculated it from the next words.

  Now: it is the second at which the clip starts in the player and in the MP4 file.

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

- c45a2db: **Before:** each sentence of George, the English voice of aula, was one random take of the pitch, the rhythm and the loudness. A lesson sounded like many takes (aula-voice v0.0.21-george).

  **Now:** George learned the average of 16 takes of each sentence, so he says all of them in one way (aula-voice v0.0.22-george). His voice file has the same size. aula makes the English speech again one time.

- c0260cb: **Before:** the Spanish voice of aula was Dora (`aula/dora-es`), at 24 kHz.

  **Now:** it is Jorge (`aula/jorge`), at 48 kHz. He learned from the same speaker as George, and he knows the meaning of the words. This is an early version of his voice. If a Spanish video names `aula/dora-es` in its theme, write `aula/jorge`. aula makes the Spanish speech again one time. His voice file has 38.8 MB; that of Dora has 26 MB.

- a8d3452: The files of a site name each file of aula's CDN by its key.

  **Before:** The file with the times of a video with music had the address of aula's CDN, also when `aula.json` sets `cloud`. The page did not download from this address. The data of a page also had the place of the voice file in the asset cache of the computer that built the site.

  **Now:** The file with the times has only the key and the SHA-256 of each music file. The page has only the URL and the SHA-256 of each file that it loads.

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

- 3efe294: An option that neither Manim nor aula has is a type error at your line.

  **Before:** `m` accepted such an option and ignored it: `vertexConfig: { colour: "#f00" }` of a graph, `width` of a `StealthTip`, `tipShape` of a `LabeledLine`, `includeSign` for the texts of a `Table`, or `runTime` in the options of `ChangeSpeed`. `aula check` passed, and the picture did not change.

  **Now:** `aula check` gives a type error for each of them. A key of `vertexConfig` that is not an option and not a vertex of the graph is an error too. `elementToMobjectConfig` takes the options of the entries of that table, or of any entry when you give `elementToMobject`.

- 78930a6: A path in `AULA_CACHE`, `TMPDIR` or `NODE_EXTRA_CA_CERTS` can be from the current folder.

  **Before:** The background process of aula read such a path from its own current folder. So `AULA_CACHE=.cache aula check` stopped with "Permission denied", and `aula export` could not make its temporary folder.

  **Now:** The path is from the folder where you run the command, with each `--isolation`. A variable with an empty value is as one that is not there. A relative path in `XDG_RUNTIME_DIR` or `XDG_CONFIG_HOME` does not count: this is the rule of XDG.

- 7d12cc2: Counts that the engine multiplies have a limit for their product: 100 000 for things that it makes, such as the cells of a grid. The steps of `StreamLines` have the limit 5 000 000, and the pairs of vertices of the `spring` layout 50 000 000.

  **Before:** Each count had a limit, but not the product. `m.StreamLines` with two ranges of 90 000 values did not end, and `arrangeInGrid({ rows: 2 ** 30 })` stopped the engine with "an engine bug, not a chapter error".

  **Now:** The call gives an error at your line, before the work: `Mobject.arrangeInGrid: rows × cols is 65 536 × 65 536 = 4 294 967 296; the limit is 100 000`. The same is true for `ArrowVectorField`, `StreamLines`, the `spring` layout of `m.Graph`, `thickDiagonal`, `repeat`, and the tabs of `m.Text` and `m.Code`.

- f6f350e: **Before:** on a phone, the buttons in the middle of the picture hide at the end of each video, also when nothing comes after it, as in an embed.

  **Now:** they hide only when the next video or the message is over the picture. With nothing after the video, the large button in the middle is "Watch again".

## 0.59.0

### Minor Changes

- 9c022a1: aula-cloud: each member of an organization has one of four roles, in place of the levels `write` and `admin`.

  | Role       | What it can do                                                                     |
  | ---------- | ---------------------------------------------------------------------------------- |
  | **Reader** | Watch all the videos and all the drafts, and write issues, comments and answers    |
  | **Writer** | Also make projects, push, publish, and make MP4 files and narration URLs           |
  | **Admin**  | Also archive a project, change who watches it, change a role, and choose who joins |
  | **Owner**  | Also rename the organization, and transfer it to another member                    |

  An organization has a new page **Settings**. There, the owner changes the name and the address, and transfers the organization. **Rename** is not in the menu of the home page now. With **Everyone who signs in joins**, the owner and the admins choose if each person who signs in joins the organization, and with which role.

  An archived project refuses four things only: a push, a new issue, a new comment or answer, and a change of its settings. An organization admin does all the rest as before: for example, publish a draft, stop and retry a run, and clone.

  The config names no organization. A new install has none: an install admin turns on **People can make organizations** in the Install Admin Panel, and makes the first one in the web app.

  This release changes the tables of the database: stop all the old servers first, then start the new ones.

  After the update:

  - **Nobody joins an organization at the sign-in.** If `autoJoinOrg` had an organization, turn on **Organizations can add everyone who signs in** in the Install Admin Panel. Then set **Everyone who signs in joins** on the page **Settings** of the organization. The members of now stay members.
  - **Each organization has one owner.** It is the person who made it. If nobody knows who made it, it is the admin with the oldest account. If it has no admin, it is the member with the oldest account. For the organization of `seedOrg`, this can be another person than the one of `seedOrg.adminEmail`: that right was only in the config. Look at the page **People** of the organization. The owner can transfer it on the page **Settings**.
  - A member with the level `write` is a writer, and one with the level `admin` is an admin.

- 9325606: aula-cloud: people invite, remove and leave in their organization, with no install admin.

  - **Invite:** on the page **People**, an organization admin gives an email and a role: Reader, Writer or Admin. A person who has an account is a member at once. Another person is **Invited**, and becomes a member at their first sign-in. aula-cloud sends no email. An organization admin can cancel an invitation.
  - **Remove:** an organization admin can remove each member except the owner.
  - **Leave:** each member except the owner can leave, on the page **Settings** of the organization. Each member has this page now.

  A person who left or was removed has no access at their next request, also not with git, an agent or a narration URL. What they made stays. **Everyone who signs in joins** does not add them again: only an invitation brings them back.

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

- d682b98: aula-cloud: an install admin changes the limits and the other settings on a page of the web app: **Install Admin Panel** in the menu of the profile. The servers use a change in one minute at most, with no restart. The config file names the install admins. An organization admin is not an install admin.

  After the update:

  | File                         | Change                                                                                                   |
  | ---------------------------- | -------------------------------------------------------------------------------------------------------- |
  | `aula-cloud-bff.jsonc`       | Add `installAdmins`, a list with your email: `"installAdmins": ["maria@example.com"]`.                   |
  | `aula-cloud-bff.jsonc`       | Remove `seedOrg`, `autoJoinOrg`, `canCreateOrgs`, `agentSetups` and `limits`.                            |
  | `aula-cloud-git-build.jsonc` | Remove `appUrl`, `videoLanguage`, `s3`, `limits.maxProjectMediaMegabytes` and `limits.maxFileMegabytes`. |

  Then open **Install Admin Panel** in the menu of your profile. Its page **Settings** starts with the values of the example files, and nobody can make an organization. If your install had other values, set them there.

- d682b98: aula-cloud: the install admins have the Install Admin Panel at `/-/install-admin-panel`, outside the organizations. It has the settings, a list of the organizations, a list of the people with their last sign-in, and the changes of the settings. Only the list `installAdmins` of `aula-cloud-bff.jsonc` names them, and their right opens only this panel.

  The server keeps the time of the last sign-in from this release. A person who does not sign in again shows **Not known**.

- 7762271: A command continues after a TypeScript error, and only `aula check` blocks on it.

  **Before:** one type error stopped each command that loads a video. The output had only the type errors.

  **Now:** the code runs, and the command gives all its results. The type error shows one time, at its line and above the other findings.

  | Command                                                      | A type error is                                |
  | ------------------------------------------------------------ | ---------------------------------------------- |
  | `aula check`                                                 | An error, together with all the other findings |
  | `preview`, `timeline`, `speak`, `draw`, `export` and `build` | A warning                                      |

  With `"warningsAreErrors": true` in `aula.json`, it is also an error of `export` and `build`.

- f451f59: **Info** in the menu **Advanced** of the player shows the voice of the video.

  **Before:** Info had the version of aula, one version of aula-voice and the commit. The version of aula-voice was always that of the English voice, also for a video in Portuguese or Spanish.

  **Now:** Info has the narrator that is selected, the id of the voice, its version, its provider and its language. The version is that of the voice that made the sounds of this build. The bug report has the same values.

  - The version of a voice of aula is its release of aula-voice, for example `0.0.21-george`. A new release always makes the speech again. Before, a person had to change a second number, and with no change a video could have sounds of two releases.
  - **The speech of the voices of aula is made again one time.** It is free.
  - A speech server can give the optional text `provider` for each voice in `GET /voices`. aula-cloud gives the name of the server in `speechServers`.

### Patch Changes

- 0106823: aula-cloud: the log of a build writes its counts as `Files: 7` and `Packages: 3 (on the server: 2, from npm: 1)`, in place of `7 files` and `package-lock.json has 3 packages: 2 are here, 1 comes from npm`.
- ef4b6b3: The stylesheet of the player has only the classes that the player can show, so it is 10% smaller to download. The look is the same.
- 5bae3b8: The notice about num2words, the source of the English number words, is in a file of its own in `third-party-licenses` of a built site: `aula-spoken-NOTICE.txt`. It was in `aula-voice-g2p-NOTICE.txt`.

## 0.58.1

### Patch Changes

- 6fb4aea: **Before:** the vowels of George, the English voice of aula, had a haze above 5 kHz: the dark spots of the sound were about 0.5 dB too shallow (aula-voice v0.0.20-george).

  **Now:** they are as deep as those of the voice that he learns from (aula-voice v0.0.21-george). The lengths of his sounds do not change, and his voice file has the same size. aula makes the English speech again one time.

## 0.58.0

### Minor Changes

- dde33de: A comment and an issue in aula-cloud are a card with a clear order: who, their words, the place in the video, and the answers.

  **Before:** a comment was some lines of small text. The person, the words, the sentence of the video and the answers looked the same. Grey text had low contrast. A changed sentence did not show which words changed.

  **Now:** a card starts with the picture and the name of the person. An agent has a robot. Their words are the largest text. The place in the video is a box with one link: a play mark, the time and the title. A changed sentence shows its changed words, as on the tab **Changes**. The answers are on a line, and "Closed" and "Opened again" are steps with an icon. A long sentence is cut, and **Show all** shows the rest.

- 27518b9: aula-cloud says first which videos a draft adds, removes and changes.

  **Before:** the tab **Changes** had one list, and some of its texts were false. A draft that replaced a video said "Every video changed".

  **Now:** the tab starts with a line such as "1 video added, 1 removed, 7 unchanged." Then it has a group for each kind, and each changed video says what is not the same. `aula build-cloud` writes `settings` for each video: a hash of its title card, of its music and of its captions. The number and the heading of the default chapter card are not in the picture hash of a chapter any more.

- dde33de: A comment on a draft of aula-cloud keeps its sentence and its revision as data, as an issue does.

  **Before:** the server had only one text for a comment: a line such as `Video "…", chapter "…": "…"`, then the words of the person. The tools called a comment a thread.

  **Now:** the text has only the words of the person. The server reads the sentence from the revision that the person watched. When the draft changes or removes the sentence, the comment shows it. The dialog **Comment on the draft** selects the sentence with arrows, as **New issue** does.

  The prompt of **Ask agent** has the words, the sentence and the video. A comment that you write in a card of a chat has the time and the voice too. A comment that its agent took back is in no list.

  | MCP tool before        | Now                                                                                                                                                                                                                           |
  | ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `threads`              | `comments`: each comment has `text`, `revision`, `place` and `answers`. `place.says` has the number of the newest revision that is ready, and what it says there. A changed sentence is in parts, with the words that changed |
  | `start_thread`         | `write_comment`: it takes the `link` of a video of the draft with `sentence` or `seconds`. With no `link`, the comment is on the whole draft                                                                                  |
  | `answer` with `thread` | `answer` with `comment`                                                                                                                                                                                                       |

  When you update the server: the first start changes the names of two tables, and keeps each comment, its answers and its activity. An old comment is on the whole draft, and its text keeps the line with the sentence. It gets the newest revision of the draft at the time of the comment. Stop the old servers before you start the new ones: the old ones cannot read the comments after the update.

- dde33de: Below a video of a draft in aula-cloud, the comments are those on this video, in the order of the video.

  **Before:** the list had the comments on all the videos of the draft, the newest first. A comment had no way to its sentence in the video above it. The tab **Comments** of a published draft started with an empty list.

  **Now:** the list **Comments on the draft** has a part for each chapter. A click on the time of a comment moves the video there. The comments whose sentence is not in the revision are first. When other videos or the draft itself have open comments, a line such as "3 open comments on other parts of the draft" goes to the tab **Comments**. A published draft shows all its comments in one list. The speech balloon of the player says "Comment on the draft".

- b655bd5: The pages of a draft in aula-cloud show only the issues that the publish of the draft closes.

  **Before:** the pages of a draft also listed open issues that the draft does not close, with a search, a choice between the open and the closed ones, and a menu.

  **Now:** the tab **Issues** of a draft, and the list below each of its videos, have only the issues that the publish closes. A row of the tab plays the draft at the sentence of the issue. The tool `draft` still warns about an open issue whose sentence the draft removes.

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

- 587945f: aula-cloud has the page **Narration**: each sentence of a voice, its cost, and what is left of the plan.

  **Before:** a person saw the limits only when a request was refused, or with the MCP tool `voices`.

  **Now:** each member opens **Narration** of an organization. Three bars have what the person used in the last hour, day and week. A chart has the cost of each of the last 30 days, and a list has each sentence with its voice, its build, its result and its cost. A member sees only their own sentences. An admin sees those of all the people, or of one person.

- 58d332e: Each member of an organization makes a narration URL for one hour, and speaks with each voice.

  **Before:** only an admin of one organization made a narration URL, with a name and a number of days. The server kept a row for each URL, and the web app had the page **Narration URLs**.

  **Now:** the MCP tool `make_narration_url` has one input, the address of the organization. Each member can call it. The URL works for one hour, while its person is signed in and is a member. It opens the voices of aula too, and the speech counts for its person. The server keeps nothing. The tools `narration_urls` and `expire_narration_url`, and the page **Narration URLs**, are gone.

  `aula-cloud-bff.jsonc` must have one new setting in `limits`: `speechCallsPerPersonPerHour`, the sentences that one person can ask for in one hour with narration URLs.

  `aula build --prebuilt` and `aula export` ask for the list of the voices again when the server is busy, for at most 2 minutes. A restart of the server does not stop them.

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

- 26d2c6f: aula-cloud counts what the speech of each person costs, and has a limit in US dollars.

  **Before:** aula-cloud counted new sentences and their characters. It did not know what a person spent, and nothing stopped a person who spent too much.

  **Now:** each sentence that aula-cloud answers has a row with its person and its cost. When a person reaches the limit of an hour, a day or a week, aula-cloud refuses their next push, their next retry of a build, and the next sentence of a narration URL that they made. The voices of aula are free and always speak. The page of a commit shows what its new sentences cost. The MCP tool `voices` now gives an object: `voices` has the list, and `dollarsLeft` has what the person can still spend.

  `aula-cloud-bff.jsonc` must have three new settings in `limits`: `speechDollarsPerPersonPerHour`, `speechDollarsPerPersonPerDay` and `speechDollarsPerPersonPerWeek`.

- 370ded9: A speech server gives the price of each voice and the cost of each sentence.

  **Before:** a speech server, the HTTP server that speaks the voices that are not of aula, said nothing about money.

  **Now:** each voice of `GET /voices` has `dollarsPerMinute`, and each sound of `POST /speech` has the header `Speech-Cost-Dollars`. The two are required, and a free server gives `0`. `aula export` and `aula build --prebuilt` with `--speech-server` print the new sentences and their cost at the end: `12 new sentences, $0.05`. The MCP tool `voices` of aula-cloud gives the price of each voice. After the new status `402`, the person is over a limit of speech: the command stops, shows the text of the server, and does not ask again.

- 7236fd8: The search, the filter, the page and the tab of each list of aula-cloud are in the URL.

  **Before:** a reload kept the text of a search, and lost the filter, the page of the list and the open tab. A link could not have them.

  **Now:** a reload, Back and a link show the same items, for example `/acme/activity?view=all&q=publish` and `/acme/projects/finance/drafts/maria-edit?tab=comments`. Each page of a list is a GET of its URL. Each tab of a draft and of a version is a link, so a middle click opens it in a new tab.

- 2470830: The text of a comment or an issue that a person did not send stays in the browser.

  **Before:** a page of aula-cloud that loaded again deleted the text in the dialog. An open tab loads in full after each update of the server. A comment that the server refused on the page of a draft stopped the web app.

  **Now:** `localStorage` keeps the text of each dialog of an issue, a comment and an answer. The dialog starts with it. The text goes away when the server takes it, when the person signs out, and after 30 days. The page of a draft shows why the server refused a comment.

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

- 60cb31c: aula-cloud shows on each project if it is **Private**, **Unlisted** or **Public**.

  **Before:** the list of projects and the page of a video did not say who can watch.

  **Now:** the label is in the list, on each tab of a project, on the page of a published video and in **Share**.

### Patch Changes

- 6a0b2e8: The setting **Highlight spoken word** of the player makes the spoken word bold and gives it the other colour of the captions. The other words are not darker.
- 83dbfca: The page Narration of aula-cloud tells a screen reader that its chart loads.

  **Before:** while the file of the chart loaded, its place was empty, and nothing said that a part was to come.

  **Now:** the place of the chart has `aria-busy` until the chart is there. The page looks the same.

- c5d8ac9: The log of the background process says why the process ends before a command can see the end.

  **Before:** a command that met two background processes at their end could print `the aula daemon ended two times at its start` and a log with only `started`. Nothing said why.

  **Now:** the error says that the process was at its end and did not run the command. The log in the error has the reason, for example `takes no new command: a command has another limits.maxMemoryGigabytes`.

- 3c6d0e8: The background process of aula keeps one voice model for all asset caches, and it starts ffmpeg without a copy of its own memory tables.

  **Before:** the process read the voice again for each asset cache and kept each copy. It also copied its memory tables at each start of ffmpeg, so `aula export` was slower when the process was larger.

  **Now:** the process keeps one copy of the voice, and the start of ffmpeg does not depend on the size of the process.

- e3c1c86: **Before:** the sound of George, the English voice of aula, came from 4,000 training steps with critics (aula-voice v0.0.19-george).

  **Now:** it comes from 24,000 steps of the same training (aula-voice v0.0.20-george). His rhythm and his pitch do not change, and his voice file has the same size. aula makes the English speech again one time.

- eb4018b: aula-cloud refuses a push of a person who started the most builds of the hour, before anything changes in git. Git shows the limit, its setting and the time to push again. A retry of a build gets the same answer. Before, the push passed and its build waited for hours. The setting `limits.buildsPerPersonPerHour` is only in the settings file of the frontend server: remove it from `aula-cloud-git-build.jsonc`.
- f2a53a2: A reading of a word is its exact sounds in the International Phonetic Alphabet (IPA), and each speech server gets them.

  **Before:** you corrected how a voice says a word with another spelling: `pronounce("nginx", { say: "engine x" })`. Some sounds and stresses have no spelling. A speech server got only a text, with that spelling in it.

  **Now:** you write the sounds: `pronounce("nginx", { ipa: "ˈɛndʒɪn ˈɛks" })`, and the same in `theme.narration.lexicon`. `{ say }` is an error. `aula check` gives an error for a sound that the language does not have. The page Narration of the method has the sounds of each language.

  `POST /speech` has the new list `ipa`: the place of each word with exact sounds, and its sounds. The words come from the author and from the lexicon of aula. The text keeps the normal spelling. **A speech server must read `ipa`.** The name of a kept sentence includes `ipa`, so aula and aula-cloud make each sentence again one time, and a server that costs money takes the money again.

  The `'s` directly after a word of `pronounce` is spoken too: before, the voice left it out.

- 5ae3180: aula-cloud keeps the place of a video page when a person goes Back to it and reloads at once.

  **Before:** a scroll at the moment of Back put its place in the history of the video page. For 0.1 s after the video page came, a reload opened that page at the wrong place, for example at its top.

  **Now:** the history has the right place as soon as the video page is there.

- 6800660: The focus of the camera changes with a softer curve and has a weaker blur. When the play has no `rateFunc`, a change of the focus follows `easeInOutSine` (before: `smooth`). This is for `s.camera.autoFocus`, `s.camera.focus.animate` and `m.Restore(s.camera.focus)`. The start value of `blur` is 0.35 (before: 0.5).
- f680c5f: The narrator keeps the spaces beside a word with exact sounds.

  **Before:** a word with exact sounds, from `pronounce` or the lexicon, could be joined to the words next to it. In "From A C++ B it goes", with the sounds `ˈtuː` for `C++`, the narrator read "A", "to" and "B" as one word.

  **Now:** when the text has a space beside such a word, the narrator reads it as a word of its own.

- 68d3613: `aula speak` keeps the sounds that are made, and a finding of a picture does not stop it.

  **Before:** an `embed` or a `show` with an error stopped the command. One chapter with an error stopped all the chapters. When the speech server refused one sentence, the command wrote no file, although the other sentences were spoken and paid.

  **Now:** the command speaks each chapter whose text can be read. An error of the text stops only its chapter. The sentences that are spoken get their files and their page. Then the command prints the errors, and the exit code is 1. After a type error, `speak`, `export` and `build` say what the new sentences cost.

  An error of a `show` or of an `embed` does not stop the read of the chapter: `aula check` gives all the errors of these items at one time.

  With `--isolation sandbox`, the error of a path outside the current folder says which folder the command can use, and how to go on.

- 6013777: `aula timeline --words` prints only the spoken words: the number and the heading of each chapter, then the text of each paragraph of the script. It has no notes, times, sources or findings.
- b342fa7: The speech server of aula-cloud speaks the voices of aula too, for example `aula/george`. So a program that knows only the contract of the speech server can use each voice of the install. The `aula` program still speaks its own voices itself, and ignores them in the list of a speech server.

## 0.57.2

### Patch Changes

- eb182aa: aula-cloud: Back to a video page, and a reload of it, show the place of the page where you were. Back to a draft or a version shows the tab that was open. The find of the browser also finds the text of closed chapters and of unchanged paragraphs, and opens them.
- 8329859: **Before:** George, the English voice of aula, spoke at 24 kHz. The highs of his vowels were spread over each period of the pitch, which is heard as a buzz, and an equalizer lowered them.

  **Now:** he speaks at 48 kHz, with sound up to 20 kHz. The highs of his vowels have one sharp pulse in each period of the pitch, as a real voice has. He has no equalizer. His voice file has 29.7 MB in place of 28.4 MB, and his rhythm does not change. aula makes the English speech again one time.

- ba1652f: aula-cloud keeps the npm packages of the projects on the disk of the builds. A build downloads only the packages that no build used before, so it also passes when npm is down. The settings file of the git + build server needs the new setting `cache.packages`, for example `{ "maxGigabytes": 1, "unusedDays": 30 }`.
- df6dae7: **Before:** when one speech server of aula-cloud was stopped, the tool `voices` gave an error, and each build with a voice of another speech server failed too.

  **Now:** aula-cloud uses the last list of voices of the stopped server. Only a new sentence of its voices gives an error, which names the server. When the server comes back with another version of a voice, build again.

- 255fc3c: aula-cloud: each row of Drafts, Commits, Runs, History and Issues is a plain link to its page, at each place of the row. A middle click, Ctrl+click, "Open link in new tab" and "Copy link address" work on all the row, not only on its title.
- f599371: aula-cloud, in the browser of the code of a project:

  **Before:** "View raw" and "Download" of a file were buttons. "View raw" opened a temporary copy of the text, so its address stopped working, and a person could not copy the address of a file.

  **Now:** they are links to the file on the server. "Open link in new tab", "Copy link address" and a middle click work, and the address continues to work.

- f599371: aula-cloud, in the code changes of a draft or of a version:

  **Before:** the header of a file covered the first item of the open "Diff options" menu, so a person could not press "Unified".

  **Now:** each menu and each dialog shows above the page.

- f967397: aula-cloud: the page People is only for an admin, as Narration URLs is. A member with the level `Write` has no tab People, and the address of the page gives the refusal 403. An admin who takes their own level away goes to the page Projects.
- d1901f0: **Before:** aula-cloud refused to publish a draft that has the commits of another draft, when the other one was published while the page was open.

  **Now:** it publishes the draft. The version has the files that the person reviewed.

- 5cf57ca: aula counts 80 MB of memory for each sentence that the voice speaks, and not 64 MB: the new voice of George needs up to 68 MB. With little memory, fewer sentences then run at the same time.
- bdca014: The player makes the silent parts of a saved sound as fast as the parts with speech. On computers with an Intel processor, silence took about 20 to 30 times longer when the sound device does not play 48,000 samples a second, so a video with long silences was slow to load.
- a611d2d: aula-cloud: a server that stops starts no run of the queue. Before, it could start the next run at the moment of its stop, and the list of the runs then had one more stopped run.
- 569fdef: **Before:** after each publish on aula-cloud, the agent had to merge `main` into each other open draft, also when the drafts were about different videos. The commit of a version had only the version before it as a parent, so git did not know that `main` has the commits of the draft: a merge of `main` could keep a text that a later version removed.

  **Now:** the commit of a version has two parents: the version before it, and the head of the draft. After a publish, and after each build of a draft that passed, aula-cloud merges the newest version into the open drafts that do not have it. It keeps the merge only when each video of the draft and of the new version is in it, the same as in the draft or the same as in the new version. The draft then gets the revision "Version 12 added", with its own build. Else the agent merges `main` as before. `aula build-cloud` writes the files that each video reaches into `build.json`, so the project needs this version of aula.

## 0.57.1

### Patch Changes

- 7e14871: **A `show` with no function is the error `show-open-move` of `aula check`, `aula build` and `aula build-cloud`.** Before, only `aula export` gave this error, and the other commands counted the open moves and passed. So an unfinished video cannot be published on aula-cloud: its build fails. Give the `show` its move, or make it a hold with `(() => {})`. `aula timeline` and `aula preview` work with open moves, and count them. The count line of `aula check` and its `--json` have no number of open moves: they are in the errors.
- e3d8490: `aula check` gives an error of a theme one time, as a finding of the project: `--json` has it with no `video`. The line "a, b: not checked" is gone. When only the project has errors in a check of more than one video, the `next:` line says `aula check` with no `--video`.
- ab9b38f: **Before:** aula-cloud refused the build of a push when the person had the most builds of the hour, and the person or the agent had to retry it. The tool `export` read a height such as `4K` as text.

  **Now:** the build waits and starts by itself when the hour has room. The answer of the push, the tool `draft` and the page of the draft give the time. A retry over the limit starts no run, and gives the time when it works again. The height of `export` is a number: 720 or 1080.

- e4e3a88: While aula-cloud makes an MP4 file, the MCP tool `download` answers with the state of the file and says when to call it again. Before, it refused, and the agent called `run` to wait. `retry`, `export`, `run` and `git push` now name the tool that gives the result: `draft`, `project` or `download`.
- 0cb2a76: aula-cloud: the home page has the tabs Drafts and Issues, with the open drafts and the open issues of all the projects. Each tab has their number, when there is one or more. The search of the two lists also finds the name of a project.
- dc9efb8: aula-cloud: in the list of the issues of a project, the "…" button of an issue opens its menu. Before, a click on it opened the video.
- 052d42d: **Before:** a jump back to another chapter could make a click in the sound of the player. The sound of the old place fades out in 10 ms, and its samples could be gone before the end of the fade.

  **Now:** the player keeps the samples of the old place until its fade ends. A jump has no click.

- e3ad3ab: **aula-cloud builds a project whose `aula.json` has no `cloud`.**

  **Before:** the server refused such a project before the build. The author added `cloud`, pushed again, and only then got the errors of the videos with no `linkId`.

  **Now:** a build of aula-cloud has its own address, so it does not need the field. A video with no `linkId` is the error `link-id-missing`, with the line to write. `aula check --cloud <origin>` also gives this error.

- 9b6af4b: `aula export` makes a video of 1920×1080 pixels when you give no `--resolution`: the same size as aula-cloud. The check `picture-too-large` measures a picture at this size.

  `aula export --captions picture` always draws the captions in the picture, also when the theme has `captions.on: false`. aula-cloud does the same for a download with the captions in the picture.

- 2c6925b: **The player and the web app of aula-cloud have fewer texts.** The menu of the player has no note above the options of a setting, and the first option of each setting is "Auto · 1×", with the value. The empty lists, the dialogs and the settings of the web app keep only the text that a person needs.
- 06086b3: aula-cloud: the page Activity has a search. It finds the actions by the person and by the names in them, also an old name of a project or a draft.
- 363d2ab: aula-cloud: Drafts, History and the comments on a draft have a search, and Drafts and the comments have a choice of what they show. Each page of an organization shows the name of the organization above its title.
- f627a0a: aula-cloud: the issues of a project and the issues below a video have a search, with the choice between Open and Closed beside it. The choice replaces the button that showed the closed issues.
- ca39a64: aula-cloud: Downloads, Runs, People and Narration URLs have a search. It finds the rows of all the pages of the list.
- 8bc4bc5: The MCP server of aula-cloud has the new tools `project` and `draft`. `list` now gives only one line for each project. `project` gives the published videos of one project with their links, and its open drafts. `draft` gives one draft: its build, the videos that it changes with their links, its errors, and why nobody can publish it. The page of a draft reads the same data.
- c465cfc: The voice engine speaks a voice of 24 kHz and a voice of 48 kHz: the weight file of the voice has its rate. A voice of 48 kHz keeps its sound above 12 kHz, and no filter changes its rate. The voices of aula sound as before.

## 0.57.0

### Minor Changes

- f025dc1: The sound of a video has 48,000 samples a second, and not 24,000. A voice of a speech server keeps its sound above 12 kHz in the saved sound, in the player and in the MP4 file: send a WAV file of 44.1 kHz or 48 kHz. The voices of aula and the music sound as before, and their videos keep their times. The size of a site and of an MP4 file stays almost the same. The first build after the update speaks each sentence again: on a computer, aula also asks the speech server for each sentence again, which can cost money. An install of aula-cloud keeps the files of its speech server and does not ask again. Build a video again to get the better sound.

### Patch Changes

- 61c75f8: The background process ends the type checker of a project 10 minutes after the end of the last run of the project. Before, it counted from the start of the run, so after a long export the next command had to start a new one.
- 943589d: The changes of the narration in aula-cloud show the old paragraph at the left and the new one at the right, each whole, with the changed words marked. On a phone, the new paragraph is below the old one. When two paragraphs in a row change, each one is compared with its own new text.
- a53cc76: `limit-scene` is an error for each scene over 1 MB after gzip: also for a thumbnail, at its `AulaThumbnail` call, and for `aula draw`. `shuffle` gives the same order in each thumbnail, so two videos with the same thumbnail share one file. `renderScene` takes the fonts and the ink of `project`, and throws an error for a scene over the limit. `walkChapter` and the option `drawOnly` of `renderChapter` are gone.
- 132e653: The player keeps the focus in a menu or a dialog that a person opens while another dialog of the player closes. Before, the dialog that closed took the focus back to the settings button some tenths of a second later, and Escape did not close the new menu.
- 862d72d: The home page of an organization in aula-cloud has a search over projects, playlists and videos, which filters while you type. A project there shows its first 2 playlists and a button for the others. It also shows the numbers of its open drafts and its open issues, and no more the numbers of its playlists and videos.
- 910a153: aula-cloud: an admin finds the archived projects on the page **Projects**, with the choice **Active** or **Archived** beside the search. The setting **Show archived projects** of the profile menu is gone. The link of an archived project, or of its video, now always opens for an admin. For each other person, an archived project does not exist, as before.
- 23b098f: In aula-cloud, each open issue and each comment on a draft has one "…" menu in the place of its icons. A person reads the name of each action before the click: **Answer**, **Ask agent**, **Close**, **Open again**. A narration URL that works has the same menu, with **Expire**.
- d31e0f7: **Activity of aula-cloud opens with your own actions.** The page has a selector with two choices. **Mine** has what you or your agent did, and **All** has the actions of all the people. Before, the page had only the list of all the people.
- 943589d: The page of a draft in aula-cloud says when the draft does not have the newest version of the project: "Version 12 is not in this draft: ask your agent to update the draft, then review its changes again." **Publish** is disabled then, also while the videos are prepared.
- 89b645b: An open tab of aula-cloud compares its own version with each page that the server gives it: also an error page, the answer of an action and a reload in the background. After an update, the first of them loads the tab in full. Before, an error page gave the old tab the new version, and a later page could fail because its data was not of the type that the old code knows.
- a33e98a: A thumbnail and `aula draw` show an object with a negative z-index, as a chapter does: `setZIndex(-1)` puts it behind the other objects and over the background. `renderScene` and `traceScene` take the background as their second argument.
- d31e0f7: **In aula-cloud, a page that not each person sees has a tag with a word.** **Admin** is on Narration URLs. **Code mode** is on Runs, a run, the commits of a branch, a commit, and Code, and on the tabs Commits and Runs of a draft and of a version. The tag is in the tab of the page and beside its title. The other pages have no tag.
- 2682316: **On a phone, aula-cloud shows the current tab and the tab with the focus in full.** A row of tabs that scrolls fades at its ends. The fade is now 24 px and not 48 px, and a page opens with its tab before the fade. Before, a part of a wide tab was pale, for example the end of "Narration URLs".
- 61c75f8: The background process keeps the type checker of the 10 projects used last. Before, it kept one for each project that had a command in the last 10 minutes, and 12 small projects used about 500 MB.
- dd92437: Five changes of the page of a video in aula-cloud and of the player.

  - **The Article and the Markdown have one scroll.** Before, the page scrolled and the text in it scrolled too. Now the text has all the window below the top bar, and only the text scrolls. The issues and the comments show in the views **Video** and **Slides**.
  - **The button Download of a video opens the dialog Download video**, the same one as in the menu of the video. Before, it opened the tab **Downloads**. The tab no longer has a filter for one video (`?video=`).
  - **Download video says where an agent can make the file**: on its computer, up to 4K, or on aula-cloud, up to 1080p. The prompt has the rule to choose. **Share** of `METHOD.md` and the MCP tool `export` have the same rule.
  - **Info of the player always shows the version of aula, the version of aula-voice and the commit**, with each voice and in each place. Before, it showed "Made with aula." and the voice. The bug report has the same three facts.
  - **On a phone, the name of a draft is in the line below the top bar**, in full. Before, the bar had space for only one letter of it.

## 0.56.2

### Patch Changes

- 5be2443: The sound of the player has no click when a setting changes the sound two times in less than 50 ms, for example two quick changes of the music.
- 4fa534d: aula-cloud: **Connect your agent** has a tab for a member of a team of Claude, who only signs in: the owner of the team adds the connector one time. The new setting `agentSetups` of `aula-cloud-bff.jsonc` says which steps an install shows: `"claude"`, `"claudeTeam"` or the two. It is required: add `"agentSetups": ["claude"]` to keep the steps of today.
- 04929db: aula-cloud: a page of another site can choose the chapter of the video that it shows, by the id or the number of the chapter. `?chapter=` or `?chapterNumber=` in the URL of the embed chooses where the video starts, and the message `aula-chapter` moves it later.
- ea1fc19: aula-cloud: a video in a page of another site, on its own page and in the card of a chat shows its picture before the player loads. The code of **Share** has a dark background and `loading="lazy"`, so the box of the video is not white while it loads. A code that you pasted before continues to work: add `background:#111` to its `style` to get the dark box.
- 8ff6671: The Auto resolution of the player keeps all the pixels of the picture while the computer draws about 30 pictures a second. Before, it asked for up to 120 a second. When there are fewer than about 30, the picture gets 75% of its width and height, and then 50% only if 75% is not enough. Before, it went from 100% to 50% in one step.
- 4973d32: aula-cloud: the aula button of the player in a page of another site and in the card of a chat opens the page of the full video. Before, it went to the homepage of aula, and in a card it did nothing.
- d5cd5e4: **Before:** George, the English voice of aula, chose the rhythm and the pitch of a sentence only from its sounds.

  **Now:** he also uses the meaning of the words, and he learned from 5,653 more recordings with names, asides and tags ("..., you know."). His voice file has a small language model for this (ELECTRA-small of Google, Apache-2.0), so its size is 28.4 MB in place of 11.8 MB. `aula check` uses it too, for the length of a sentence. aula makes his speech again.

## 0.56.1

### Patch Changes

- 1e52230: `aula export` counts 36 MB more for each clip in a chapter: the most that ffmpeg 7 can use, and not the most of a usual run. Before, the chapters with clips that started together could use more than the memory limit.
- 9924acb: aula-cloud: each page has one parent, and the arrow of the top bar always goes there. The arrow of a video of a draft goes to the draft, that of a video of a version to the version, and that of a published video to the project. A playlist has no page: it is a group of videos on the page of the project. Each page of a video has **Next**, the next video of the playlist in the same revision or version. The link of a video of a draft has the draft and the number of the revision, and the link of a video of a version has the number of the version: the old links with a commit open nothing.
- cb1aae8: aula-cloud: an update from 0.55.1 keeps the data. The first server that starts changes the tables of the database. Make a backup first: to go back to 0.55.1, put it back.

## 0.56.0

### Minor Changes

- 0760314: The clip of an `embed` is drawn below screen space. The notice and each object of `s.addFixedInFrameMobjects`, such as a logo, stay over the clip in the player, in the MP4 file of `aula export` and in the stills of `aula preview`. While a clip with a picture shows, no part of the world shows, also not in the notice band.

### Patch Changes

- 13b029b: An error of the theme of a playlist shows and counts one time in `aula check` and `aula build`, and its line names each video that was not checked. In `aula check --json` this error has no `video`. An unknown rule id, or a wrong option of a rule, in a theme shows at the file of the theme, not at the title of the video in `aula.json`. A wrong field of a theme names the file one time and gives its fix.
- 314605a: The code that draws a frame has one type for the world and one for screen space, so an effect cannot go over a logo or the notice. No picture changes.
- 151bfb5: The player makes the bands of the music one time, when the music loads. Before, it made them again at each change of a music setting.
- 2f59a1a: The balance of the music now fits the voice that speaks. aula measures the mids and the highs of the voice in each chapter. Where the music is less than 15 dB under the voice, it goes down, by 10 dB at most. Before, the music had one fixed equalizer for all voices, and it is gone: each video sounds a little different.
- 9991f9c: A command stops only for an error in a part of the project that it uses. `aula draw`, and a command on another video or chapter, now work when `aula.json` names a chapter, a thumbnail or a theme that is not there yet. A missing `linkId` stops only `check` and `export` of the whole video, and `build`. When the theme of one video does not load, `aula check` and `aula build` now also give the findings of the other videos, and the last line of `aula check` names the first video with an error.
- 0db482f: aula-cloud: nobody can rename the organization of `seedOrg` in the app. Its home page has no **Rename**, and the server refuses the change. The server writes `seedOrg.name` as its name at each start: to change the name, change the settings file and start the server again. An admin can still rename each other organization.
- 682eda1: aula-cloud: a draft whose build did not start yet says that its videos wait for their turn, and its page shows them when they are ready. A closed draft that is not ready has no Retry and no Ask agent. The card in a chat says "Open the draft", the same at each width.
- d373279: aula-cloud: with code mode off, the pages show only what helps a person to watch, comment on, publish, download and share videos. The runs, the builds and the queue are only in code mode. A draft or a version whose videos are not ready says so in plain words, with Retry or Ask agent, and Retry stays on the page.
- 11b00b6: The settings menu of the player has **Resolution** in its main list, before **Advanced**. **Info** is the last row of **Advanced**.
- 3d52c33: aula-cloud: each push to a draft is a revision with a number, a message, a person, a time and a state, and a person sees it with code mode off. The page of a draft has the tab Revisions. Each page of a video or a playlist of a draft, and the card in a chat, says which revision it shows. The page of a video says when a newer revision comes and when it is ready, and the video that plays does not change. `list` and `threads` of the MCP server give the number too.
- 0a18064: `aula build --isolation sandbox` and `aula export-cloud` work on a Linux kernel without `CONFIG_PROC_CHILDREN`, with their limit of the memory. Before, the run ended after 5 seconds with `No such file or directory (os error 2)`.
- bebf19e: The player no longer stops with "RuntimeError: unreachable" at a speed of 1.75× or 2×. It happened for some videos, when the player prepared the last moments of the video.
- d3ad5d8: `aula build --prebuilt`, `aula build-cloud` and `aula export` ask for the speech of a video as soon as they know its text. Before, they first drew the texts of its slides.
- 1589c55: `aula build --prebuilt`, `aula build-cloud` and `aula export` ask for the speech of the videos while they draw the thumbnails. Before, they first drew the thumbnail of each video. After an error in a thumbnail, `aula check` now also gives the errors of the drawings of the chapters.

## 0.55.1

### Patch Changes

- c9d8747: All speech of `aula/george` is made again with his new model of 0.55.0. Before, a sentence that was in the asset cache kept the speech of the old model, and a video could have the sound of the two.
- cfe3d3c: An aula-cloud install can use two or more speech servers at the same time, so it can move from one speech server to another, one video at a time.

  **Before:** the setting `speechServerUrl` had the URL of one speech server.

  **Now:** the setting `speechServers` in `aula-cloud-git-build.jsonc` replaces it, with a name and a URL for each server: `"speechServers": { "phonon": "http://phonon-native-en:8080" }`. The tool `voices`, a build and a narration URL see one list with all the voices. An error of a speech server has its name.

## 0.55.0

### Patch Changes

- 8751eb8: The fade at the end of a chapter hides only the picture of the chapter. The notice and the logos (`s.addFixedInFrameMobjects`) stay on the screen. Before, they faded too, and they came back in one frame at the start of the next chapter.
- a5518e0: When an aula-cloud install does not have the files of the version of aula that a project uses, the error `voice-download` says that, and gives two ways to go on: update the install first, or use `--cloud` with the address of aula's own host. Before, it said to check the network.
- 7caf36f: `aula/george` has less noise in his voiced sounds: a temporary equalizer lowers 4,850 to 9,200 Hz by 6 dB there. The words have the same lengths and the same pitch. In a `say` such as "A Y dot example", the "A" is the letter, and not "uh". A `say` that is only "A B testing" is "uh B testing" now.
- 91f1106: Each server of aula-cloud reads its own settings file: the frontend server reads `aula-cloud-bff.jsonc`, and the git + build server reads `aula-cloud-git-build.jsonc`. No server reads `aula-cloud.jsonc`. The error of an MP4 export that needs more memory names `aula-cloud-git-build.jsonc` as the file of `limits.maxMemoryGigabytes`.
- 2e40a3e: The narration of a video is at most 1 hour, by the estimate of its text: the characters at the rate of the language, the pauses, and 1 second or more for each sentence. More is the error `narration-too-long`. aula finds it before it asks a voice for the video.
- 4cc0752: `aula timeline --json` has no `voice` any more: it was the default voice of the language, also for a video with a different narrator. `aula player` and `aula build-cloud` have the same error for an output folder that they cannot use.
- f150852: The sampler and the painter of the player have one copy of each step that they had two times. The picture is the same.
- 10c2c7d: The memory for the drawing commands of a frame has room for the fade at the end of a chapter from the start. Before, it could grow one time in the fade.
- 6255ef9: At its start, each server of aula-cloud waits for Postgres and the bucket, for 5 minutes at most. The log says what it waits for and why.

  **Before:** a server stopped at the first try that failed.

  **Now:** it tries again each 2 seconds. When the database does not exist and its user cannot make it, the log says which database to make and which user must own it. A wrong password or a wrong access key still stops the server at once.

## 0.54.0

### Minor Changes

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

- e4b22e8: `aula export` and `aula export-cloud` keep the video of each chapter and the sound of the file in the asset cache, in the folders `aula-render/` and `aula-sound/`.

  **Before:** each export drew and encoded all the chapters. When a video had a clip, it then encoded all the pictures a second time to lay the clip over them.

  **Now:** an export makes only the chapters that changed, with their clips in them, and the last step copies. The settings `cache.render` and `cache.sound` have the limits of the folders. In `aula-cloud.jsonc` they are required.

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

- fa5b6af: aula-cloud: the page of a run shows the errors and the warnings as one list, with the warnings in a group for each rule and video. A failed run has the button **Ask agent**, with a text for your agent. The page also has who started the run and its duration. In code mode, each error opens its line of the log. A build over the hourly limit says when you can retry it.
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

- d94d120: aula-cloud builds a video in the sandbox of aula, with `--cloud <its origin>`. The environment variable `AULA_SERVER` is gone.
- ca1a315: The code of a chapter runs at the same time as the check of its types. Before, it waited for the check. `aula check <chapter>` takes about 50 ms less. With a type error, the command shows only the type errors, and it prints and writes nothing that the code made. A type error takes about 40 ms more to show.
- 78597f6: **Before:** in aula-cloud, a person wrote a comment on a published video, and the list of the comments was below that video. A project had no list for all its videos.

  **Now:** two changes. What a person writes on a published video has the name issue: what must change. The page of a video works as before, with its list of issues at the same place.

  An addition: a project has the new tab **Issues**, with the open and the closed issues of all its videos, the newest first. An open issue shows the draft that closes it. A closed issue shows the draft or the answer that closed it. A click on an issue opens the video at its sentence. An issue is in the list too when its sentence or its video is gone.

  - The button of the player and its dialog have the name **New issue**, with the question "What must change?".
  - A draft has the tab **Issues**, with the issues that it closes. A comment on a draft stays a comment, in the tab **Comments**.
  - The MCP tools `comments` and `write_comment` are now `issues` and `write_issue`, and the tool `fixes` takes `issues`.
  - The database tables changed: start the server with no data.

- ef7dbd0: aula-cloud: in code mode, a draft and a version have the tabs **Commits** and **Runs**, and the line under the title starts with the state of the newest build, the commit and the branch. The card **Errors** of a draft shows at most 3 errors, with a link to all of them in the run, and has **Ask agent**. A draft whose build waits in the queue says so.
- 0b3e965: New command `aula export-cloud <video> <file.mp4>`: it makes the MP4 file of a video from the files that a build saved, for a server. It loads no project, runs no code of the video and makes no speech. The file has at most 1080p and 60 frames each second.
- 6848c09: **Before:** `aula export` gave an error for a video whose narrator is a voice of aula-cloud. The only way to get an MP4 file was to change the video.

  **Now:** `aula export <file.mp4> --narrator aula/george` makes the file with the voice of aula, and prints the voice. The video does not change. Without the option, the error stays, and it names the option.

- ab80f83: `--isolation sandbox` runs a command on a project that you do not trust. The code of the video gets only the current folder, the asset cache and a new temporary folder, one address, the memory of `limits.maxMemoryGigabytes` (4 GB when no file sets it) and 60 minutes. It gets no environment variable and starts no other program.

  `--cloud <origin>` gives the aula-cloud install of the voice files, in place of the `cloud` of `aula.json`.

- ab84238: A shape that code draws again (`m.alwaysRedraw`, `addUpdater`) moves smoothly on a screen of any rate. `aula build` runs the function 240 times each second and not 60. The scene keeps the shapes that the movement needs, each at most 0.1 pixels from the shape that the code drew. Before, the scene kept one shape for each 1/60 second.

  - An arrow or a label that follows a straight move takes two shapes in the scene, for a move of any length.
  - A curve that changes for 8 seconds takes about a quarter of the bytes. A curve that changes a lot in 2 seconds takes about 30% more.
  - A play with such a function takes more time to build.
  - The hint of `limit-scene` and `heavy-object` for such a curve names the step of the plot, as `xRange: [0, 6, 0.05]`.

- 342b352: A video opens with its thumbnail and one large play button. A click at any place of the picture, Space and the play button of the bar start it. When the browser stops the sound (a page in the background, a phone call) or refuses a start with no click, the player shows the same button, and no pause icon.
- b32fa04: The last picture of a chapter fades out, in place of a jump to the next chapter. The fade takes the last 0.5 seconds of the silence at the end of the chapter, so the video does not get longer. The notice of the video stays. The last chapter of a video keeps its picture. The slides, the article and the stills of `aula preview` show the full picture.
- 4d95188: Four limits of aula-cloud are settings in `limits` of `aula-cloud.jsonc`: `speechRequestsAtOnce`, `downloadDays`, `maxProjectMediaMegabytes` and `maxFileMegabytes`. They are required: a server does not start without them.

  `speechRequestsAtOnce` is for the whole install, and the next sentence waits for its turn. A computer has the same setting for `--speech-server` in `~/.config/aula/config.jsonc`, with the built-in value 8.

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
- 9b407cf: In aula-cloud, an admin can make a secret narration URL with their agent. The three new MCP tools are `make_narration_url`, `narration_urls` and `expire_narration_url`. A URL works for 1, 7 or 30 days, or until an admin expires it. The new page **Narration URLs**, only for an admin, lists them. It answers the two requests of a speech server, so aula on the computer of a person can use the voices of the install.
- 57b865c: The `aula` program checks the types with the native TypeScript 7.1.2 (`tsc`), which is in the npm package of the program, and not with TypeScript 6 in V8. The check of one chapter takes some tenths of a second. It counts only the errors of the files that the command loads: a type error in one chapter does not stop `aula check` of another chapter.
- e0836e4: The `aula` program runs the voice model and the G2P model as native code, with AVX2 or NEON, and speaks several sentences at the same time. Before, they ran as WebAssembly, one sentence after the other. For one video with an empty voice cache, `aula build --prebuilt` takes 8.5 s in place of 42.6 s, and `aula check` takes 1.5 s in place of 2.9 s. The page still uses the WebAssembly. The speech of the program is near that of the page, not equal byte for byte.
- 4500a09: The code of a video gets no clock and no random numbers.

  **Before:** `Date.now()`, `new Date()` and `Math.random()` worked in a video, so two builds of the same code could give different videos. Only the documents said not to use them.

  **Now:** each of these calls throws an error at its line, and the error says what to write in its place. The same is true for `Date()` and for an `Intl.DateTimeFormat` that formats no date. A date that you write works as before: `new Date("2026-01-31")`.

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

- d5ea2cb: The output of a command has one form, for one video and for many.

  - `aula check --json` prints one JSON object for the project. Each finding and each note has the id of its `video`. A finding of the project has no `video`.
  - The last count line of `aula check` gives the totals of the project, for one video too: `lessons: 1 video, 0 errors, 1 warning, 0 open moves, 0 notes`. A clean video has no line of its own.
  - `aula preview` always prints the count line.
  - The last line of `aula export` always names the voice of the file.
  - aula-cloud: the page of a run always shows the warnings in a group for each rule and video.
  - aula-cloud: in the tab **Videos**, the chapters of a video are closed until a person opens them. **Info** always names the videos of a voice.

- 4b5b22f: aula-cloud serves the videos on the host name of the app. The setting `media` and its second host name go away, with the grant in the URL of a video and the cookie `aula-media`: the cookie of the sign-in opens a private video. The link of the player for a page of another site is `<app>/<org>/embed/<link id>`. A build can have only PNG, JPEG and SVG pictures, MP4, WebM, WAV and MP3 clips, and JSON files: a build with another file fails, and the error names the file. aula-cloud writes the page of each video.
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

- 12e79b4: In aula-cloud, a published video has one link, `/<org>/v/<link id>`, for each visibility of its project: the app and **Share** show the same link. A signed-in person gets the page of the app there, with the issues. A person with no sign-in gets the public page, or the sign-in when the project is private. The sign-in is the same for a private video and for a link that does not exist.

  - The video of a commit is at `/<org>/projects/<address>/commit/<commit>/videos/<video>`.
  - The MCP tool `list` gives the id of each video before its link.
  - The MCP tool `write_issue` takes the `link` of the video in place of `address` and `video`.

- a5a7b3f: `aula build --prebuilt` and `aula build-cloud` write each final sound as Opus at 96 kb/s, in place of raw PCM. A sound is 4 times smaller: 0.72 MB for each minute, not 2.88 MB. The player decodes it. The length of each chapter, the join of two chapters and a jump to a sentence stay exact. A web host must answer range requests, as before.
- c1e6c9b: The player paints one picture for each refresh of the screen, at the exact time that the listener hears: 120 pictures in a second at 120 Hz, not 60. When the computer cannot paint each refresh, the player paints every second or third one, so the movement stays regular.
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

- fa684ba: The player makes the bitmaps of the pictures (SVG, PNG) in a worker of its own, so a large picture does not stop the painting. A chapter is ready on the seek bar, and plays, only when all its bitmaps are there.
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

- d8a5b1f: The player has a Resolution setting (Settings → Advanced): Auto, 100%, 75%, 50% or 25% of the width and height of the picture while the video plays. Auto uses 100%, and 50% on a computer that is too slow for a large picture. A paused video and the captions are always sharp.
- 57407f0: Rust code now opens a project (a folder with an `aula.json`), loads its modules and checks its types. `aula draw` runs in Rust too: JavaScript runs only the code of the drawing.

  - `eval`, `new Function`, `WebAssembly`, `SharedArrayBuffer` and `Atomics` do not work in the code of a video.
  - What `console` prints, and the text of an error, has its control characters escaped (`\u{1b}`): only a newline and a tab stay.
  - A command ends with an error when the code of the project prints more than 16 MB with `console`.
  - aula reads a picture, a font or a clip only when the code imports it.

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

- 92439ee: **Before:** each part of aula-cloud wrote its own `Cache-Control`. A page had `no-cache` or `no-store`, and some CDNs keep such an answer for a short time.

  **Now:** each answer has one of three values. A file that anyone can get is `public, max-age=31536000, immutable`, a file that needs a sign-in is `private, max-age=31536000, immutable`, and each other answer is `private, no-store`. A CDN in front of aula-cloud needs one rule for the whole host name: obey `Cache-Control`. The install guide has the settings that the CDN must have.

- e530bdc: `aula check <chapter>` checks the types of that chapter and of what it imports. Before, TypeScript read each file of the project for one chapter, so the check took longer in a project with more chapters. Now the time of the type check does not depend on the number of chapters, and it grows only a little with the number of videos.

  - A type error in another video does not stop the check of a chapter, or a command with `--video`. `aula check` with no chapter and no `--video` finds each type error.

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

- 82ce38a: aula shares `limits.maxMemoryGigabytes` between its work with fixed sizes, and does not look at the memory that is in use. With less memory, it does less work at the same time. Work that is larger than the limit is an error at once.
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

- 541166b: aula-cloud takes the address of a new project before it makes the repository, and the MCP tool `remote` counts a write token only after it accepts the address.
- fd181f1: aula-cloud: an admin can read the archived projects. The agent of an admin always reads them through MCP: `list` shows them last, with the mark `ARCHIVED`, and `show`, `issues`, `threads` and `warnings` read them. In the web app, an admin turns on **Show archived projects** in the profile menu. Nobody can change an archived project. A database table changed: start the server with no data.
- 259a89e: aula-cloud refuses the tool `archive` for an issue that a person closed. An agent could archive its own issue after a person closed it with an answer, and the answer then went out of the list of the closed issues.
- 5fc746e: aula-cloud: one function decides the answer for an archived project, so each action of the web app and each MCP tool gives the same one. An admin who reads the project gets "the project … is archived", also from **Retry**. Each other person gets "there is no project …", and the tool `remote` says that the address is taken. Before, each action had its own answer: 403, 404 or a text.
- 22a6f54: The article of a video: the loading screen stays until the pictures in the first view of the page are painted. Then the pictures come one after the other, from the top to the bottom, and the ones in the view come first.
- bd5a581: The program downloads the files of the voices and of the music, checks them and keeps them in the asset cache in native code. It also checks the version of the aula packages and makes the notice of a later version there. Before, JavaScript did this work.
- fee12b2: aula removes old speech and old times from the asset cache.

  **Before:** each sentence that a command spoke stayed in the asset cache with no end, and its folders only became larger.

  **Now:** the background process, and the server of aula-cloud, clean the folders of the results every 10 minutes. The speech of a sentence goes when no command used it for 90 days, and its times go after 30 days. The speech takes 10 GB at most, and the times take 500 MB at most for each folder. The files that aula downloads stay.

- 125b7ac: The limits of the folders of the asset cache are settings, and the settings file of aula-cloud has no built-in values.

  **Before:** aula-cloud had fixed URLs for aula's CDN and for npm.

  **Now:** on a computer, a person can give other limits in `~/.config/aula/config.jsonc`. Without this file, the numbers of aula count. In aula-cloud, `cache`, `cdnUrl` and `npmRegistryUrl` are required in `aula-cloud.jsonc`: a server does not start without them.

- 12fd3f1: aula-cloud: the git + build server compares git with Postgres each minute, and repairs what is different. When Postgres does not answer after a push, the pages now show the new head and the build starts at most about two minutes after Postgres works again. Before, this needed another push, a Retry or a restart. Each repair writes one line in the log. A closed draft gets no build from this check.
- 6481790: `plot` and the other functions that draw many points on axes ask the engine for the ends of each axis one time, and not for each point. This includes `plotParametricCurve`, `plotPolarGraph`, `plotImplicitCurve`, `plotLineGraph`, `getArea`, `getRiemannRectangles`, `getGraphLabel` and `getVerticalLinesToGraph`. A curve that `m.alwaysRedraw` draws again builds faster.
- 7723538: The errors of a build are a list with fields. An error of the check in `build.json`, the record of `aula build-cloud`, has the same fields as a warning: the video, the chapter, the message, the fix and the rule. The two also have the file and its line.

  An error that a chapter throws has the number of the chapter in a field, and its message does not start with "video one, chapter 2:". The terminal shows its file and its line, as before.

  aula-cloud keeps this list with the build. In code mode, the pages of a build, a commit and a draft show each error alone, with a link to its file at that commit. An error of another step, for example `npm ci`, has the step and the end of its output. The log of a build has each error one time. For an agent, `list` gives the first 10 errors, and the new tool `errors` gives all of them with their fields, 50 at a time.

- cbc9d91: `aula build` and `aula install` are native code of the `aula` program: JavaScript runs only the code of the video. The page of the player has a little less code.
- f3c4b2f: aula-cloud: the log of a build that ended is a file in the bucket, and its rows leave Postgres. A database table changed: start the servers with no data.
- 401b729: aula-cloud: the log of a build shows the warnings of the check in yellow, how many builds are before this one in the queue, the subject of the commit and the number of its files, and the size of what the server stores. A request for the log that fails changes nothing on the page: the next one asks for the same lines.
- af68055: aula-cloud: on the page of a failed build, the errors are above the steps. The line numbers of the log are in a column.
- 6c967c4: aula-cloud keeps each line of a build at the moment that it comes, and the page of the run shows it, also while the build runs. The steps are a list as in GitHub Actions: each has its state and its time, and opens to its numbered lines. The step that runs is open, and the window follows its new lines until the person scrolls up. The step that failed is open at its error. **Raw log** opens the log as plain text. A log has 1 MB or less. The step `wait` is `queue`.

  When a server runs `aula build` or `aula build-cloud`, the command writes its progress on stdout. `aula check` in a terminal also shows its progress for a project with one video, and says which videos it checked.

- 730349e: `aula build` opens the project one time after its check, and makes the narration script of each video one time for all the files of the site.
- 274fe7e: aula-cloud: the texts, the times, the file lists, the errors and the warnings of a build go to the bucket, each file by the hash of its bytes. Postgres keeps only their hashes. A build with no change adds nothing to the bucket for its videos. The tab History gets the line of each version from the new column `summary` of `versions`. A new version of aula alone does not make each video "changed". The pictures of the lists are at the URL of their video, and `/stills/` goes. The MCP tool `list` gives the number of changed videos, with no number of chapters.
- d4743ef: aula-cloud: the queue of the builds is in the database, and one task of the server starts the builds from it. Before, the order was in the memory of the server, and a stop of the server ended each build that waited or ran. Now a build that waits keeps its place. When the server is lost, the build that ran ends as "Stopped", and a new run of it starts by itself. No process of a build stays after its end. A build waits with no time limit.
- 813554d: aula-cloud: the git + build server does not start when its builds can use more memory than it has.

  The server compares `buildsAtOnce` x `maxMemoryGigabytes` with its memory, or that of its container, at its start. When it is more, the server ends with an error that has the numbers and says what to change.

- 205232e: `aula build` and `aula build-cloud` save the chapters of all the videos and voices at the same time. Before, they saved one voice of one video after the other, so a project of short videos did not use all the cores. When a chapter cannot be drawn, the command shows the errors of the first such chapter in the order of the project.
- 4167359: The error of a callback (an updater, a rate function, a path function) is thrown by the call that the chapter made, and always has a line. A chapter that catches it gets that error, and a later error is reported as itself. A function that returns a wrong value to the engine is an error with that value, and the code `js-callback-threw` does not exist.

  A full call stack gives the same output wherever the stack becomes full. When an error stops the check of a video, `aula check` prints the count line and the `next:` line, as for each other error, also for a project with one video.

- a46b35d: aula-cloud: the page server sends each question about git directly to the git server, with no function between them. A file in git and a commit of a draft have one type each. No page changes.
- 0337744: The player draws the caption one time for each word, and not for each picture of the video. With captions, a video that fills a 4K screen plays much more smoothly. The caption looks the same.
- 63bc8c4: aula-cloud: the card of a chat speaks MCP Apps with the official package `@modelcontextprotocol/ext-apps`.
- 7cfea90: aula-cloud: the card of a video in a chat shows the player when it opens: the thumbnail and one large play button. One click plays the video. The card has no Play button of its own. In a small player, the control bar no longer covers a part of the large play button.
- 850a809: aula-cloud: the token in the URL of a card in a chat has no time limit. A video in a card continues to play after one hour, and stops when the MCP client is signed out or the person loses the access.
- 32416d4: `aula check`, `timeline`, `preview`, `export` and `build` do the work on the chapters of the videos at the same time, on all the cores. Each chapter runs in one of several V8 isolates. An error that stops the engine in one video does not hide the findings of the other videos. `m.randomColor()` starts again for each chapter, so a chapter gets the same colours with and without the other chapters.
- 0186fb7: The program does the work on the chapters of `aula check`, `timeline`, `preview`, `export` and `build` in Rust: the order of the steps, the narration script, the predicted times and the drawing of each chapter. JavaScript only runs the code of a chapter, one step at a time. A chapter loads in the isolate that needs it, and not in each one, so what its code writes with `console` when it loads is there fewer times.
- 61de3f1: A step of `alwaysRedraw` or of an updater takes less time. To read a method of an object, JavaScript no longer goes through a `Proxy`. An updater that moves the ends of a line calls the engine two times, not seven. The pictures are the same.
- d05e797: `aula check` and `aula timeline` are native code of the `aula` program: JavaScript runs only the code of the videos. The commands print the same text and the same JSON.
- 8b1cf27: The model of `aula check` and `aula timeline` moves from the WebAssembly engine to the native code of the `aula` program. The commands print the same text and the same JSON.
- 0944d6b: The program reads the kind and the length of a clip from the file, one time in a run. Before, each run of a chapter gave all bytes of its clips to JavaScript and to the WebAssembly engine. `aula build` of a project with 325 MB of clips needs 0.7 GB of memory, and needed 2.1 GB.
- 7721955: `aula export` reads a clip only as an MP4, WebM, WAV or MP3 file, and only from a file. A clip whose content is of another format gives an error with the name of the clip. Before, `ffmpeg` read each format that it knows.
- 6f6d73a: **Before:** when the browser speaks, the music went down too late for a clip in a chapter, or not at all. **Now:** it goes down while the clip plays, as in the exported video.
- 0a857ec: aula-cloud: a draft that is closed, pushed and closed again in one second closes. Before, the second close was refused with "the draft could not be closed: close it again".
- 31a54d5: aula-cloud: the database is Postgres 18 in place of a SQLite file. The setting `databaseUrl` has its URL with no password, in place of `databaseFileName`, and the environment variable `DATABASE_PASSWORD` has the password. An install runs one more container, and starts with no data. A backup is now two parts: a `pg_dump`, and the volume `data` with the git repositories.
- c2e9b14: aula-cloud: the files that the viewers load go to an S3 bucket, each one by the hash of its bytes, in place of a tar for each site in the volume `builds`. The new setting `s3` has the endpoint, the region and the bucket, and the environment variables `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` have the access key. Make a backup of the bucket.
- e2d4391: aula-cloud: the server gives the files, the commits and the changes of the code as typed data of each page. The route `/api/artifacts/` is gone. The Code page and the code diffs look the same.
- 1b5c06e: The `aula` program reads its command line in Rust. `aula --help`, `aula <command> --help` and an argument error start no JavaScript, so they answer at once.
- f604506: aula-cloud: in the lists of issues and of comments, the text is first. The person and the day are below it, small and gray. The issues of a video have a heading for each chapter. **Close** and **Ask agent** are small icon buttons. Only code mode shows the id of an issue, and the commit that closed a comment on a draft.
- 712ad1f: aula-cloud, code mode: the page of a commit has one head, with the state of its newest run, its parent, its branch and **Browse files**. A commit that is not the newest one of its draft has a link to the newest one. The list of the commits of a draft shows their number, and each row has the word of the state of its build.
- c6ae756: The `aula` program for Linux has its JavaScript as bytecode of V8. A command does not compile it at each start. The program for macOS still compiles it.
- e012bb4: `m.Create` shows a picture file (`m.Image`). Before, the picture did not show during the animation, nor after it until something else changed on the screen.
- 84b7dfb: The voices `aula/dora-pt` and `aula/dora-es` have new models (aula-voice v0.0.4-pt-br and v0.0.5-es-419). Two small networks now make their pitch and their rhythm, as for `aula/george`: each starts from noise and gives one way to say the text, where the old models gave the average of the ways. The noise is a function of the text, so the same text always gives the same audio. The word times change, and both speak about 2% slower. aula downloads the new weight file of each voice that you use (26.0 MB) one time, and makes the stored speech of the two voices again.
- 0a9e76d: aula-cloud: the MCP tool `download` gives a link that downloads the MP4 file, `<app>/<org>/download/<token>`. The agent gives it to the person in the chat, and the person does not sign in. The link works for 15 minutes. For a new link, the agent calls `download` again.
- 001015b: The page of a draft of aula-cloud has the tab **Comments** in place of the tab **Threads**, and the page of a video of the draft has the same list. A button shows the closed comments. The web app does not use the word "thread" any more.

  The page of a published video has a button for its closed issues, "Show 12 closed". Each closed issue shows its answer: the text of the person who closed it, or the version that fixed it.

- 32e0a5e: aula-cloud: while a build runs, the server makes and sends the code changes of a page only when their commits change.
- eff212a: aula-cloud: the number of open drafts of a project, on the home page, is a `Link` of Kumo in place of a `LinkButton`. It is blue, as the other links.
- 997979a: `aula build` draws each chapter one time for its check, and does not draw it again to find formulas. A video with many moving objects and no formula builds faster. An error in a thumbnail now stops a plain `aula build`, with its file and line. `drewFormula` and `VideoPart` are not in `@beff/aula` now.
- f791849: `aula export` is native code of the `aula` program: JavaScript runs only the code of the video. It writes the same MP4 file and prints the same text.
- 01ffb3a: **Before:** `aula build` copied the clips of a video into `<video>/media/`. The option `--thumbnails` wrote a PNG file of each video into another folder.

  **Now:** the clips are in `aula-mix/` with the other files of the videos, as `<hash>.<extension>`. A clip that two videos play is one file. The PNG file of each video is there too, and `--thumbnails` is gone.

  For aula-cloud: a database table changed. Start the servers with no data.

- d1f154d: `aula export` and `aula build` end sooner after an error, and the same error comes first in each run.

  **Before:** when a sentence or a chapter failed, the command first did much of the other work, and with two errors the one that you saw could change from run to run.

  **Now:** no work after the error starts, and you see the first error in the order of the video. The requests to a speech server that run at that moment still end, and their sentences are kept.

- 353d9f4: The voice `aula/george` has a new model (aula-voice v0.0.16-george), and he sounds clearer.

  - **His sound:** the part that makes the sound learned from the public critics of Vocos and BigVGAN v2, and it follows the loudness of the highs of the voiced sounds, from 5 to 12 kHz. So his vowels have less buzz.
  - **His pitch and his rhythm:** two small networks make them. Each starts from noise and gives one way to say the text, where the old model gave the average of the ways. The noise is a function of the text, so the same text always gives the same audio.
  - **The hyphen:** the English G2P writes the hyphen between two words, and he reads it. Before, "word-for-word" and "word for word" had the same sounds.

  The word times change, and he speaks about 3% slower. aula needs 1.8 times as long to make his speech. aula downloads the two new files (the G2P, 3.2 MB, and the voice, 11.8 MB) one time, and makes the stored speech of this voice again. Portuguese and Spanish do not change.

- a5af830: aula-cloud: Postgres has one row for each draft and one for each published version. The lists of the projects, the drafts and the builds, and the pages of the public videos, read these rows and no git repository. Git stays the original: when the server starts, it writes the rows again from the repositories. A database table changed: start the server with no data.
- 784da00: aula-cloud: git checks the token before it looks at the project. With no valid token, each address gets the same answer: call the tool `remote` for a new token. Before, a person with no token learned from the answer that an address had no project, or that its project was archived. Now only a person who can read an archived project gets "the repository … is archived".
- a41d901: The voice engine runs the network of the durations only when a call gives no durations. The live player gives them for each sentence, so it speaks a sentence in less time, with the same sound.
- e60bb34: aula-cloud: on `SIGTERM`, the server ends its running builds itself, and puts the next run of each one at the top of the queue. The next server starts them at once. Before, the builds broke in the middle.
- 6303b82: `m.Image` works in the function of `AulaThumbnail`, as in a chapter. Before, it stopped with "called outside a chapter".
- 2f0f108: `aula install` does each step when it comes to it, in one file. Before, one part made a list of the steps and a second part did them. When the path of the skills is a file and not a folder, the error now says so.
- 822ad7d: In the sandbox (`--isolation sandbox`), a command starts only the V8 isolates that its memory limit can hold, also on a computer with many cores. A command starts at most one isolate for each chapter: the steps of one chapter follow each other.
- 5ba6d39: `aula check` of one chapter uses about 70 ms less processor time, and `aula draw` about 50 ms less: V8 reads the JavaScript of `aula` in the memory of the program, and does not copy it for each chapter.
- 16881b6: The theme of a kit is in the `theme.ts` of the project, one time for all the videos. A video imports no theme. It gives only what it changes, in a theme file of its own.

  ```ts
  // theme.ts
  import { m } from "@beff/aula";
  import { method } from "@beff/aula-method";
  import { theme } from "./shared/my-kit/index.ts";

  export default m.mergeTheme(method, theme);
  ```

  The notice of a theme (`theme.picture.notice`) is a string or `false`: the form `{ text: "Draft" }` is an error.

- 4045dd2: aula-cloud: the links, boxes, disclosures, icons and gray texts of the pages are the parts of Kumo. A box has a lighter edge. The caret of a list that opens is after its text. The link and the player code of **Share**, and the address and the command to connect an agent, are fields of one line with a copy icon.
- 3c5ec0c: aula-cloud: the banner of a build that waits or runs shows the spinner of Kumo, which turns. Before, it showed a ring that did not move, and the build looked stuck. The "!" icon of the other build banners is now the icon of Kumo too.
- c4f2177: aula-cloud: the buttons of the top bar and the choices of the profile menu are the parts of Kumo. **Code mode** and **Show archived projects** have a check mark in place of a switch, and the buttons are 36 px high.
- 2152f0c: The mixer of the music has a new layer, `Light`: while the camera has a light on a part of the picture, the music is 6 dB lower. It goes down in 4 seconds and comes back in 4 seconds. The narration does not change, and a chapter with no light has the same music as before.
- 8f68e25: The `aula` program for Linux on x64 is about 1% smaller.
- 4271f82: aula-cloud: the description of the tool `list` says what the queue does. A build that has not ended is "in the queue", with no time limit, or "starting" before its first step. A stopped build shows why it stopped, and an agent does not retry it when its error says that the next build starts by itself. Before, the description named a step "not started" and a stop after 60 minutes in the queue, which the server does not have.
- 0081648: **Before:** each page with a list of videos drew the thumbnails in the browser. The page had to load the engine first.

  **Now:** `aula build` saves the thumbnail of each video as a PNG file, and the lists show this file. The browser loads only the pictures near the view.

- 63a9b9f: aula-cloud: a page of the builds or of the activity starts after the last row of the page before it.

  **Before:** a page started at a number of rows from the start of the list. A new build moved each row, so the next page showed a row of the page before it again.

  **Now:** a new row moves nothing, and these two lists show no total. The queue has an index, so its cost does not grow with the old builds.

  The tables changed: write new names in `databaseUrl` and `repositoriesFolderName`.

- c2499d6: aula-cloud: the address of a project has only lowercase letters, digits, `-` and `_`. New project, the tab Settings and the MCP tool `remote` use the same rule. For `Finance`, the error gives the correct address, `finance`. The name of a project keeps its capitals.
- 5c273a7: `aula` loads MathJax at the first formula. Before, it loaded MathJax for each chapter and each `aula draw`, also when they had no formula.
- 8250a6e: `aula build` no longer writes `<video>/aula-bundle-<hash>.json` for each video.
- 7f75dca: `aula export --resolution 2160` stops at once when aula can use less than 7 GB of memory. A computer that is sold with 8 GB has enough.

  **Before:** a 4K export with little memory started, and made one or two chapters at a time. It could take hours.

  **Now:** it is the error `not-enough-memory`, before any other work. The error says where the limit is set. With `--ignore-memory`, the export goes on. The built-in limit is 4 GB, so a 4K export needs a larger `limits.maxMemoryGigabytes` or this option.

- 011e1a8: The most memory of a process of aula is the setting `limits.maxMemoryGigabytes`.

  **Before:** each build of aula-cloud could use 4 GB, a fixed number. The commands had no such limit.

  **Now:** `limits.maxMemoryGigabytes` counts for all of them.

  - On a computer, it is in `~/.config/aula/config.jsonc`. Without it, the value is 4, for each command. With less memory, aula does less work at the same time. Only `--isolation sandbox` ends a command that uses more.
  - In aula-cloud, it is required in `aula-cloud.jsonc`. It is the most memory of one build and of one export.

- f169405: The speech, the mix of the sound and the saved files of `aula build` are native code of the `aula` program: JavaScript runs only the code of the video. A project with music makes its final sounds in about a third of the time. A request to the speech server that fails says which sentence it was for.
- 2c8671e: The mixer of the sound has two channels, the music and the narration, and each rule that changes the music is one named layer. The sound of a video does not change.
- a0b0cd7: `m.MoveAlongPath` runs in the engine, and the saved scene has its motion as a formula: the path, and the speed on it. Before, the scene had one position for each 1/60 second. The option `reverseRateFunction` of `m.MoveAlongPath` now works; before, it did nothing.
- 6b2daf3: aula-cloud: a person can move a build that waits to the top of the queue. Each run of the queue has one menu with **Move to top** and **Stop**. The page of a run that waits has **Move to top** too. The database tables changed: start the server with no data.
- 7721955: **Before:** aula-cloud made no file of a video. An agent exported the video on a computer and gave the file to the person.

  **Now:** aula-cloud makes the MP4 file. An agent asks for it with the MCP tool `export`, gets the link with the tool `download`, and a person downloads it for 7 days on the new tab **Downloads** of the project.

  - The options are the voice, the height (720 or 1080), the frames a second (30 or 60) and the captions. aula-cloud does not export 4K.
  - The run of a download waits in the queue with those of the builds, and takes one place of `limits.buildsAtOnce`.
  - **Activity** has each request and each download on that tab.
  - The image of the git + build server has `ffmpeg`, a separate program with the license GPL 3.
  - To delete the old files, give the bucket the lifecycle rule for `downloads/` of the page "Install aula-cloud with Docker".

  A database table changed: start the server with no data.

- 95bdb94: The WebAssembly engine has no music mixer any more. The program and the player make the music with their own Rust code, and the sound of a video does not change.
- c206c3f: The code of a video no longer gets `setTimeout`, `clearTimeout`, `queueMicrotask`, `TextEncoder`, `TextDecoder` and `URL`, which only aula uses, or the names of JavaScript that are newer than ES2024, such as `Iterator` and `Temporal`. It has the names of the language (ES2024) and `console`.
- a19d0fc: The `aula` program makes the narration of each chapter itself, and gives it to the code that draws the chapter.
- 1331575: The highlighter of `m.Code` moves from the WebAssembly engine to the `aula` program, as native code. It uses Oniguruma, the regex engine of bat: an `aula draw` of one panel of TypeScript takes 0.65 s of processor time, and not 1.8 s. The program compiles the grammar of a language one time, and all the chapters of a command use it. Before, each isolate compiled it again. The colours are the same, and the engine file is 1 MB smaller.
- 1f4b938: aula-cloud keeps the sound of each sentence that its speech server speaks, for all its builds and narration URLs, so an install pays for a sentence one time. The page of a commit says how many new sentences and characters the speech server spoke for it. Only the git + build server now asks the speech server: `speechServerUrl` is a setting of that server only.
- df67847: The `aula` program has no more code that copies Node.

  - An error of a file has the text of the system: `cannot read /a: No such file or directory (os error 2)`.
  - An error of the package manager in `aula install` gives its exit status or its signal.
  - A time that is exactly between two decimals can round down: 2.25 s is `2.2 s`.
  - The code of a video has no `performance`, no `crypto` and no UTF-16 in `TextDecoder`. A `URL` has only its `href`.

- 3bfd0c2: - `plotImplicitCurve` and `m.ImplicitFunction` use one algorithm, and draw a curve as Manim does: lines that cross meet in one point, and a straight line has no waves. Before, there was a gap at each crossing.
  - A number that is `NaN` is an error that names the argument in `BarChart`, `roundCorners`, `plotImplicitCurve`, `ImplicitFunction`, `SpiralIn`, `StreamLines`, `choose`, `findIntersection`, the grid lines of a `Rectangle` and the colours of a vector field.
  - `findIntersection` refuses lists of different lengths. Before, it used a point at 0 for a missing item.
  - `aula check` reads an SVG file with an XML reader. A file that is not correct XML gets the error `asset-file` with the reason.
- 51f1911: aula-cloud: the servers no longer have code in the form of their old platforms (Cloudflare Workers, Node and JavaScript).

  **Before:** the servers repeated the logo and the contacts of a client that registers, and gave fewer scopes to a client that asked for fewer. The id of a site was in base32, and a publish of a first version sent the text `none`.

  **Now:** a client that registers gives its name, its redirect URIs and how it proves who it is. A token always has the scope that the person allowed. The id of a site is a SHA-256 in hexadecimal.

  An install that has data needs new names in `databaseUrl` and `repositoriesFolderName`, because the result of a build now has whole milliseconds.

- 3d0d556: aula-cloud: Retry works only when the newest run of a build failed, was stopped or was refused.

  **Before:** a person or an agent could also retry a build that passed.

  **Now:** the web app shows Retry only when it works, and the MCP tool `retry` refuses a build that passed.

- 0779143: A video has no storyboard header. `aula timeline` starts with the title and then the chapters, and the JSON of `aula timeline --json` has no field `storyboard`.

  In the method, the step "Plan" writes the chapter files with their `metaphor`, and the list of the objects as comments of `asset-examples.ts`.

- dfe095d: aula-cloud: the page of a draft no longer gets the videos of the draft two times. The server made a second list for each visit, and no page showed it. The rows of the builds, the page of a playlist and the page of the changes of one video lose the values that no page reads.
- f2acb93: The tooltip of the seek bar says "Not ready yet" for a part of the video that is not ready. It said "Not made yet", also when the part was made and only not loaded. The card in the chat uses the light or dark theme of the chat also for the colours that the chat does not give.
- 09056f8: An error message shows a very small or a very large number as JavaScript prints it: `1e-7`, not `0.0000001`.
- b7b12f1: aula-cloud: one function makes the error of a build from a problem that the engine reports, and one function makes a page of a list from another page. The errors and the lists stay the same.
- d90a4de: `aula export` on a terminal shows how many frames it drew, for example `drew 7200/18000 frames`, as aula-cloud does. `aula export --narrator` with a wrong voice gives the error `voice-unknown` or `voice-language`, the same as `aula check`. An error of the speech server comes after the report of the check, the same as in `aula build --prebuilt`.
- d4bcf13: aula-cloud makes equal MP4 files one time. It keeps a hash of all that decides the file: the scenes, the sounds and the clips of the video, the voice, the height, the frames a second and the captions. When the same file is there, or waits, or is in work, the MCP tool `export` gives that download. A new commit that does not change the video also gets the file that is there.

  A database table changed: start the server with no data.

- 5165f80: aula uses one file for each clip and each package:

  - Two folders for one package, for example two versions, are an error (`module-error`). Before, a clip of the second one played the file of the first one.
  - When the files of two clips change places, aula-cloud shows the chapter as changed.
  - A kit that is a link to a folder of the project is one module, also when a file imports it by its path. Before, it loaded two times.
  - `aula check` shows the type errors of a file that has an import without `with { type: "json" }` in a file next to it, and those of a file that only `import("./file.ts").Name` names.

- e5dcd97: aula-cloud: the state of a build, a commit and a branch have one form on each page. The state has an icon and one word (Queued, Running, Passed, Failed, Stopped, Refused, No build) and opens the run. A hash opens its commit, and a branch opens its draft. The button **Error** is gone. Each page has a title in the tab of the browser.
- 87130d4: aula-cloud: one function writes the rows of a draft or of a version from git. A publish that lost its rows gets them at the next publish of the project, and the start of the server reads git one time for each project.
- 6e1bd7c: aula finds and reads all the files of a project in one place, for the code, the types, the pictures and the hashes. A file is its real path: two imports of one file, also through a link, give one module.

  - **Breaking change:** `import()` in the code of a video or a package is the error `import-dynamic`. Write an `import` statement. `import("./file.ts").Name` in a type is correct.
  - A symbolic link that leaves the folder of `aula.json` is the error `import-outside` on a computer too, as in aula-cloud.
  - `aula check <chapter>` finds the type errors of the themes, the chapter and what they import.

- 6b7adbd: The player blends all the SVG pictures of a frame on one hidden canvas that keeps its size, so a video with SVG pictures needs less time on the graphics card. The pictures look the same.
- 55c94ee: aula-cloud: the tab **Commits** of the page **Code** is a link to the page of the commits of the branch, and a commit opens on its own page. The tab does not show for a commit that is not a branch. The page of the commits shows 10 commits, with **Next** and **Previous**, as the other long lists do.
- 4d7af6b: Two commands at the same time make the speech and the times of a sentence one time.

  **Before:** two builds at the same time that needed the same new sentence made it two times. A speech server that you pay took the money two times.

  **Now:** the first command takes a lock for the sentence, and the other one waits and reads its file. When the first one is killed, the system frees the lock, and the other one makes the sentence. The folder of the asset cache needs a file system with locks.

- d366c1e: `aula check` finds the files of a project in one way, for the code, for the types and for the rules of the theme.

  - With `--video`, the rules of the theme read each module that the video loads. Before, they did not read the module of another video that it imports.

- 7f08078: Each type of `@beff/aula` has one name. The names of `m` do not change.

  **Before:** some types had a second name in the package, for example `RawMobject` for the engine's `Mobject`.

  **Now:** a type has the same name in the engine and in the package:

  - `RawMobject`, `RawAnimation`, `RawTracker` and `RawChapter` are `MobjectHandle`, `AnimationHandle`, `TrackerHandle` and `ChapterHandle`.
  - `ScriptChapterText` and `ScriptParagraphText` are `SpokenChapter` and `SpokenParagraph`. `ScriptSayPart` is `SayPart`.
  - `Video` and `Playlist` of the site list are `SiteListVideo` and `SiteListPlaylist`.
  - `ArrangeInGridOptions`, `ShapeStyle` and `AngleShapeOptions` are `GridOptions`, `StyleOptions` and `AngleOptions`, their names in `m`.
  - The settings that the engine takes for these three are `GridSettings`, `ShapeStyle` and `AngleSettings`.

- eeb9a11: Each type of the player has one name in its source: no import gives it another one. The player works and looks as before.
- e8dcec9: aula-cloud: nobody can publish a closed draft: a push opens it again. When a draft cannot be published, the button **Publish** of its page is disabled and the page says why.
- b843c62: The CLI and aula-cloud read `aula.json` with one function. The error `bad-aula-json` gives the name of the field, its line and column, and all the fields that the file can have. The error of an unknown field has no exact line.

  A build on an aula-cloud server loads the voices and the music from the address of that server, and not from the `cloud` of the commit. An old commit builds after a change of the host name of the server.

  The build of a project with no `package-lock.json` says to run `npm install` and commit the file.

- 62d1bef: aula-cloud: the video page of a published or closed draft has no comment button, because nobody can write on such a draft.
- 4fee20b: aula-cloud: the server takes a lock on its folder `data` when it starts. A second server on the same folder does not start, and its error says to stop the other server first.
- 879d965: aula-cloud: the card of a commit with no build shows an error, and does not say "Loading…" with no end. The page of a video says if the build of the commit did not end, did not pass, or is not there. Each comment, close of a comment and message has 10,000 characters or less.
- 18ebc8d: The code of a video has the time zone UTC and the language `en-US` on each computer: `new Date().getHours()` and `toLocaleString()` give the same text for each person. Before, they had those of the computer.
- 29df9e6: aula-cloud: the page of a video has one top bar. The project, the playlist with the place of the video, and **Next** are in the top bar, and the second bar is gone. On a phone, the state of a draft and **Review** are in the same line. The player gets the space.
- b4af7a7: `aula check`, `aula timeline` and `aula preview` have one Rust type for each thing that they read, and plan their targets one time. They print the same.
- 94a7919: aula-cloud: each page with a list of videos gets them in one form.
- 34d8033: `m.Transform` between an open shape (a line, an arc) and a closed one (a circle, a polygon) is smooth at every rate of the screen. The saved scene keeps the two shapes and the speed of the move, and not the shape on each frame.
- 40f3921: The page of a prebuilt video loads 28 kB less: its Opus decoder is built for size.
- b13b3dc: aula-cloud: organizations own the projects. Each URL of a project starts with the address of its organization.

  **Before:** `https://videos.example.com/projects/finance`, `/v/<key>` and `/git/finance.git`. Everyone who signed in to the install saw each project.

  **Now:** `https://videos.example.com/acme/projects/finance`, `/acme/v/<link id>` and `/acme/git/finance.git`. A person sees only the private projects of the organizations of which they are a member. The URL of the MCP server is the same, `/mcp`, and each tool takes the address with the organization: `acme/finance`.

  - The page `/` shows **Your organizations**. An admin can rename an organization, and each old address continues to work.
  - Three new settings: `seedOrg` (an organization that the server makes, with its admin), `autoJoinOrg` (the organization that each person joins) and `canCreateOrgs` (whether people can make organizations). `seedOrg.adminEmail` takes the place of the environment variable `FORCED_ADMIN_EMAIL`.
  - An admin is an admin of one organization.
  - This release needs a start with no data.

- 2bdfae0: The program writes the output that waited for the type check as soon as the types pass, also while the code of a video is busy. Before, a line of `console.log` came only at the end of a long synchronous part of the code, so the log of a build in aula-cloud came late. When a file of the cache cannot be written, the run now fails with that error, also when the code waits for something at that time.
- 900f39b: aula-cloud: the tab **Runs** takes the place of the tab **Builds**, and shows with code mode on and off. It lists the runs of builds and of downloads: the queue at its top, then the runs that ended. Each run has one page with its state, its steps, its log, its errors, **Stop**, **Move to top** and **Retry**. Retry starts a new run and opens its page. The page of a commit has its build with its runs, and the tab **Downloads** names the newest run of each file that is not ready. The new paths are `/<org>/runs` and `/<org>/projects/<address>/runs/<run>`.
- ba8e69c: aula-cloud: the pages and the tools read the published versions only from Postgres, and the call `/versions` to the git + build server is gone. They ask git only for what git alone has: the commits, the files, the commits of one version and the base of a draft. The tab **History** works when the git + build server does not answer, and a page shows the email that the publisher has now.
- 7d2027a: A picture file (`m.Image`) that fades, moves, turns or changes its size is smooth at every rate of the screen. The saved scene keeps the start, the end and the speed of the move, as for a shape, and not the picture's place on each frame. A sheared picture now shows its shear.
- bf6d5eb: The player draws a picture that is larger than 2,300,000 pixels in strips. Chrome then draws a video that fills a 4K screen about three times faster.
- 7c14685: The player picks each picture for the time when it is on the screen, and not for the time when it asks for it. Before, the picture came about two refreshes of the screen (33 ms at 60 Hz) after its sound, so a move that starts 0.1 s before its word started too near to it. The player measures the delay while it plays: the refresh interval of the screen, and the refreshes that a paint takes.
- 1c855df: aula-cloud: the hourly limits of the MCP tools count in the call of the tool: over a limit, the agent gets an error of the tool with the time to try again, not HTTP 429.
- d8bee97: The painter of the player makes no new object for each picture while a video plays: it keeps its records and uses them again, and it draws a shape that changes on the canvas itself, with no `Path2D`. So the browser has less memory to clean while the video plays.
- 5387b3f: The pages of the player around the video use the parts of Kumo in place of our copies: `LayerCard` for the boxes, `Banner` for the notice of a video, `Loader` for a chapter that loads, `Button` for the arrows of a playlist, and the icons of `@phosphor-icons/react`. The boxes have a lighter edge and a small shadow, and the notice is a grey bar in the side column and in the article.
- 62c234f: The player reports work only when the browser has a sentence to speak. Before, a page whose browser speaks changed its state to "working" and back one time in each second of play, also when all the sound was ready.
- acc2d2c: The player writes each text of its settings menu, each name of an event of its controls and the type of a piece of sound in one place. The page looks and works as before.
- 72b8a1e: The player uses the types that the build and the site already have, in place of copies of them. The data of a page names the weight file of its voice as the site list does: with `path`, `url` and `key`, in place of `url`, `host` and `name`.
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

- 3a410c4: The page of a prebuilt player loads with a skeleton in place of the loading card: the empty box of the video, with grey shapes for the title and the list. A spinner appears after 500 ms. The picture then takes the place of the skeleton, and nothing moves. It is the same in a site of `aula build --prebuilt`, on aula-cloud, in the card of a chat and in an embed. A page whose browser speaks keeps its card. Each page now paints before its stylesheet loads.
- 6339c41: `aula preview` is native code of the `aula` program: JavaScript runs only the code of the video. It writes the same pictures and prints the same text.
- 0d9fda1: The `aula` program for Linux uses the memory allocator `mimalloc`, and not the one of musl. Each command uses less processor time: `aula check` of a video about 17% less. Its peak memory is about 20% higher.
- 250b879: aula-cloud: a build waits, for 5 seconds at most, when the system says that the `aula` program is still open for writing, and then starts it. Before, the first build of a version could fail with "Text file busy" when another build ran at the same time.
- 9237d1f: aula-cloud: the page of a project has the tab **Settings**, at `/projects/<address>/settings`, with the name, the address, the visibility and the archive of the project. The "…" menu of a project, with its dialogs Rename and Settings, is gone.
- b6a61d2: `aula` sends its requests through the proxy of `HTTP_PROXY` and `HTTPS_PROXY`, and directly to the hosts of `NO_PROXY`. No other variable is necessary.
- 7f77d8d: aula-cloud: the page of a draft reads `notPublishable` again after a person writes, closes or opens a comment on the draft. So **Publish** is disabled as soon as a comment is open, and enabled again as soon as the last one is closed. Before, it changed only when the page loaded again.
- d9136b6: aula-cloud: a push with a file that is larger than the setting `limits.maxFileMegabytes` is refused. The message has the path of the file and the limit. A file that a later commit of the same push deletes counts too.
- 7afd45b: aula-cloud: a push gives its draft the time of the push and the person of its token, and no longer the date and the email of the commit. So a draft whose commit was amended is at the top of the tab **Drafts**. The tool `fixes` refuses a closed draft, and a draft that is published while the tool waits.
- 18e4fe9: aula-cloud: the server sends lines to git after a push, so the output of `git push` gives the numbers of the build and of the run that started, the next step of the agent (call `run`), and the link of the draft page for the person. Before, the output had only the lines of git, and the agent had to call `list` to find the build and the page. The instructions of the MCP server and the tool `remote` say it too. A refused push has the same message as before. A warning of a build does not stop a review or a publish, so the texts for the agent give it as advice: read the warnings, and correct those that are right.
- 2a0eb9c: The error of a move that makes the recording of a chapter larger than 1 GiB says how many shapes code changes in the move, and how many outlines the move keeps.
- 08428fd: `@beff/aula` no longer exports the list of the voices and of the music of aula: `catalogVoice`, `catalogLanguage`, and the types `NarrationCatalog`, `LanguageInfo`, `LanguageFiles`, `Voice`, `Gender`, `MusicTrack`, `MusicInstrument`, `BedMix` and `BedDucks`. A video could not get the list that these functions read.

  A command that needs a voice which the speech server does not have gives one error.

  **Before:** `aula export` gave `wrong-argument`, and `aula build --prebuilt` gave `voice-not-on-cloud`, which said that aula-cloud does not make the voice.

  **Now:** each of them, and `aula build-cloud`, gives `voice-not-on-server`. It names the video and the voice, and gives the list of the voices.

  When a file of a voice does not download, the error always says to check the network.

- 7f4e837: `@beff/aula` has no `chapterClips` any more: only aula itself used it. The engine has no functions that nothing calls, so it is a little smaller.
- 5239616: - An error of a download, and of the speech server, has the URL and the full cause: `error sending request for url (…): client error (Connect): tcp connect error: Connection refused`. It was only a code such as `ECONNREFUSED`.
  - `NO_PROXY` takes a network, such as `10.0.0.0/8`, and has a comma between its hosts. A port in it has no effect, and `*` is each host with a name.
  - A proxy can have no `http://` before it: `HTTP_PROXY=proxy:8080`.
- 77f0005: aula-cloud: **Retry** answers as soon as the new build starts. The page of the build, of its commit and of its version shows that the build runs, and then its end, with no reload. Before, the button waited until the build ended, and a proxy could stop the request with an error.
- 75b9a00: `m.Rotating` runs in the engine, and the saved scene has its motion as a formula: the center, the angle and the speed. Before, the scene had the whole shape one time for each 1/60 second. `m.Rotate` now obeys the options `remover` and `suspendMobjectUpdating`.
- 8b1c19c: The rules of a project get the path of each video and chapter from the folder of `aula.json`, also when aula starts in a folder that is not above the project. Before, `aula check` and `aula build` with `--project` then gave wrong `project-layout` errors.
- 85a6e0b: - The still of an `embed` in `aula preview` uses the same decoder and the same scaling as a picture in a scene. A picture that is larger than the frame gets smaller with a filter that keeps thin lines.
  - `aula check --json` and `aula timeline --json`: the `place` of a note is an object with `file`, `line` and `col`, like the `location` of a finding.
  - A WAV, video or picture file that is cut in its header gives an error that says so.
- dc8dcae: `aula check` of one chapter uses about 30 ms less processor time: the safe area of the frame is a constant. Before, each chapter computed it again. The safe area does not change.
- cb034e3: The final sounds of `aula build --prebuilt` and `aula build-cloud` have the same bytes on each computer. Before, the Opus encoder used the vector instructions of the CPU, and two kinds of CPU gave different bytes for the same video.
- ba1425c: With `--isolation sandbox`, the code in the sandbox reads the asset cache. Only aula itself writes it. The asset cache and the current folder must be separate folders.
- fcf1fd9: `aula build` and `aula build-cloud` name each saved picture from its bytes in native code. aula-cloud takes the files of a build as they are.
- 2f2cbf2: The loader of a saved sound tells the player its first 10 pieces (2.4 seconds), not its first 20. The player starts at 2 seconds.
- 1576c94: The player: a scene stays in the paint worker. The page gets the number of the scene of each chapter and names it when it shows the chapter. Before, each scene went to the page and back. The worker now also answers with the painted pictures of an article and with a painted thumbnail.
- f103d92: aula-cloud: serde reads the requests of the web app. A request with a wrong value still gets 400, with the text of serde, which names the first error and not each one.
- 77daa82: `aula build --help` and `METHOD.md` now show a site on the computer with `npx -y serve --listen 8000 <folder>`, not with Python's server. Python's server does not answer range requests, so the page of an `aula build --prebuilt` site stopped with an error there. The new command works for each site of `aula build`.
- 087f3b9: aula-cloud: the web app follows a link of the server as it is. It does not read the text into a typed link first.
- 2cd06eb: aula-cloud: the name of each setting says what its value is: a URL ends with `Url`, a folder with `Folder` and a name with `Name`. A server does not start with an old name.

  | Old name                           | New name                              |
  | ---------------------------------- | ------------------------------------- |
  | `app`                              | `appUrl`                              |
  | `language`                         | `videoLanguage`                       |
  | `issuer`                           | `oidcIssuerUrl`                       |
  | `clientId`                         | `oidcClientId`                        |
  | `limits.tokensPerPersonPerHour`    | `limits.gitTokensPerPersonPerHour`    |
  | `limits.toolCallsPerPersonPerHour` | `limits.mcpToolCallsPerPersonPerHour` |
  | `data`                             | `dataFolder`                          |
  | `builds`                           | `buildsFolder`                        |
  | `speech`                           | `speechServerUrl`                     |

- dbeacc7: A sheet of `aula preview` has only the columns and rows that its pictures fill: 2 stills make a sheet of 2 × 1 pictures, not 3 × 3. The size of each picture stays the same.
- 9eb2a17: The sign-in of aula-cloud reads the ID token of the OIDC issuer, and not the access token. The client of the library `openidconnect` makes the sign-in URL (with a nonce), changes the code for the tokens and checks the ID token.

  The client of the app at the issuer needs no audience: in Keycloak, no mapper. The app asks for the scope `email` too, and the ID token must have the claim `email`. A new ID token of the hourly question to the issuer updates the email of the person.

- 8f9e7af: The player: after a click on the tab "Slides", the Left, Right, Home and End keys move the slides at once. Home and End also work with the focus on a button of the slides.
- ea20b00: `aula preview` puts the pictures of the movement of a chapter together in large images, up to 16 pictures in one image. Each picture in such an image is now 480 × 270 pixels, not 854 × 480. A full image is 1920 × 1080 pixels, not 3416 × 1920: Claude sees it at full size, and it costs an agent fewer tokens. The images of the stills and the files with one picture do not change.
- a587cf7: The engine no longer has a copy of the voice model (`tts-model`), which only the tests of aula used. The `aula` program runs the model in native code, and a page runs it in a WebAssembly file of its own.
- 7a264ba: A chapter whose code runs for 60 s ends its command with an error. Before, a loop with no end ran until a person stopped the command.
- 54f21b3: aula-cloud: a person can stop a build that waits or runs. The button **Stop** is on the page of the run and in the queue of the page **Runs**. A stop kills the processes of the build at once, and the build ends as "Stopped" with the person who did it. **Retry** then starts it again. The page **Activity** has each stop. The tool `list` tells the agent who stopped a build, and not to retry it unless the person asks. A database table changed: start the server with no data.
- 27e8f69: A Mobject keeps its list of children and its family until they change. `group.submobjects[i]`, `group[i]`, `group.length`, `for (const x of group)` and `group.getFamily()` in a loop or an updater cost about the same as an array of the video.
- 56bff6e: The tabs of the pages of aula-cloud have the size, the space and the focus ring of Kumo. The row of tabs has space around them, so it does not cut the ring: with the keyboard, a person sees its four sides.
- 4f247ed: The lines of a table (`lineConfig` of `m.Table`) take the same options in the engine as each other shape. The error for a bad value names the method of the option, as for a shape: `Mobject.setStroke: color …`, in place of `Table: strokeColor …`.
- 2f3fcf0: aula-cloud: the tables have more references and checks, so Postgres refuses a row that does not agree with the others, for example a build with the site of another project. `activity.action` is JSONB, and `activity` has the column `project`. A build stops with an error when the title of a video has the character NUL.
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

- 7163c3e: The thread of `aula check`, `aula export`, `aula build` and the other commands of a project gets its values one time, at its start. The commands print and write the same.
- a15bd12: The speech of a voice of aula has its times from its audio. The engine finds where the sound of a sentence starts and ends by its level, and the first word starts there. A word inside the sentence keeps its predicted place in the audio. So in `aula build`, `aula export` and the live player, a move at the start of a sentence starts 0.1 s before the viewer hears its word, and a pause starts where the sound ends. `aula check`, `aula timeline` and `aula preview` keep the predicted times, with no audio: the video can be a little longer or shorter than they say. The cache numbers of the three voices of aula change: their speech is made again.
- 54de5b4: aula-cloud: the frontend server makes the keys of the sign-ins, the MCP clients and the cards from the new environment variable `TOKEN_SIGNING_SECRET`. It is necessary, with 32 characters or more: make it with `openssl rand -base64 32`. `OIDC_CLIENT_SECRET` is only for the sign-in provider, so a new one signs nobody out.
- f370859: The chapter titles in the transcript of the player are headings of Kumo (16 px, semibold), so they are easy to tell from the spoken text with each font of the system.
- fe5a369: An error that stops the engine of aula has its text, the video, the chapter and the line. Before, the command stopped with `wasm trap: cannot enter component instance`. When a chapter needs more memory than the engine can have, the error `limit-memory` says so and says what to do. A chapter can now make more than 16 million objects.
- 5623fc4: The page of a video: it does not stop with the error `An ArrayBuffer is detached and could not be cloned` when two chapters finish their load at the same time, for example because they wait for the same picture.
- d4e70f6: The code of two small internal packages is now in the packages that use it. The commands and the player do the same.
- 05bc701: aula-cloud: the server is now two programs with two Docker images. `ghcr.io/lucasavila00/aula-cloud-bff` has the web app, the videos, MCP and the sign-in: it needs no volume, and an install can run more than one copy. `ghcr.io/lucasavila00/aula-cloud-git-build` has the git repositories and the builds, with the two volumes. The image `aula-cloud` ends. The two programs read one settings file, `aula-cloud.jsonc` ([the install page](https://github.com/lucasavila00/aula/blob/main/docs/cloud/install.md)). The videos and the lists work while the git + build server is stopped, and what needs git says "Try again after 30 seconds." The two servers compare a hash of the types of their calls, not their versions: two releases with the same calls work together, so a deploy can replace the servers one at a time. The database tables changed: start the servers with no data.
- 15ac3ac: The background process of aula keeps the TypeScript of each project open, as an editor does. All commands of the project use it, also at the same time. Before, each command started a TypeScript of its own.
- cd4cde5: Remove code that nothing called from the engine and from aula-cloud: the function `render-diagnostics` of the engine interface, the part of a list of curves, and the query for the email of a person. Nothing that a video or a command does changes.
- 54916ef: aula-cloud: an unexpected error of a page or of an action shows the error page, and not a box with one line of text. The error page has a link to the page that the person came from, and a link to the home page. A reload in the background that fails while a build runs changes nothing on the page.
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

- ba04834: The voice engine applies an equalizer that is in the settings of a voice model (`eq`: a gain and a list of filters). It is the last step of each sentence, so each player, each export and each stored speech has the same tone.
- 6b2361f: The native code of the `aula` program makes the speech and the times of each sentence, and keeps their files. The JavaScript of a command gives it sentences, and no longer has the tokens of a sentence or the lengths of the sounds.
- caf3c33: The `aula` program reads the text of a video in native code: it makes the narration script from the written title, headings and `say` items. The engine has no G2P, so `@beff/aula` no longer exports `checkTitle` and `titlePlace`, and `checkLexicon` gives only the entries with a wrong shape. When the download of the G2P fails, `aula check` gives the error with the findings of the video, on stdout.
- e0ecacf: The voice engine makes the harmonics of a voice 8 at a time, and the softmax of its attention in one loop with SIMD. A sentence takes about 14 % less time, with the same sound.
- 1cb217a: The `aula` program checks the voices of a video itself, so `@beff/aula` no longer exports `checkNarrator`: `aula check` gives the same errors. The error `voice-unknown` has one text. The playlist hook of a rule gets no music for a video that did not load.
- f5c4cac: aula-cloud: the top bar of a run, of a commit and of the commits of a draft has the project and the nearest level, for example `‹ Finance / Runs`. The arrow opens that level: the tab Runs for a run, the draft for its commits, and History for a commit of `main`. The page of a commit with no build also has the link of its draft. Settings is the last tab of a project.
- de5c974: **Before:** the method had one paragraph on the MP4 file. It did not say which way to use for a video on aula-cloud, or for 4K.

  **Now:** the method has the part "Share", with one table: the MCP tool `export` for a video on aula-cloud up to 1080p, and `aula export` for a larger file or for a video that is not on aula-cloud. It says who can make the narration URL that a cloud voice needs. The texts of the MCP server and the page "Share" of the website say the same, and "Install aula-cloud with Docker" says what a computer needs for a 4K file.

- 098647a: aula-cloud: the bucket has the web app files of each release, so a rolling update works.

  **Before:** each image of `aula-cloud-bff` gave only the web app files of its own release, at `/app/<path>`. During a deploy, a browser that asked a server for a file of the other release got a 404.

  **Now:** when `aula-cloud-bff` starts, it puts its web app files in the bucket at `app/<path>`, and then it answers requests. Each server gives the files of all releases from the bucket.

- 9c4e71f: aula-cloud shows the person who did each action. The list of the drafts has the column **Author**. A commit and a draft show the person who pushed them, not the author name in the commit, which nobody checks. A closed draft, an archived project, the visibility of a project and the level of a person say who set them and when. The MCP tool `list` says who pushed each draft, who published the latest version and who archived a project.
- d6161e3: A word with a sign that no rule reads is said with its numbers and its letters only, and it no longer changes the word after it. `__init__` is "init", and `foo=bar` is "foo bar". The note of `aula check` shows these words, or says that the voice says nothing for the word. A word with a reading (`pronounce` or the lexicon) no longer gives its signs to the voice. A word in square brackets goes to an `aula` voice in round brackets, and an accent alone (`d´água`) is an apostrophe.
- d9e5345: A word starts at the stress mark before its first sound, and not after it: the voices of aula give the start of the sound to the mark. So the time of a word that starts with a stressed vowel is no longer late, and each move of the method starts 0.1 s before the viewer hears its word. The pause after a sentence starts nearer to the end of its sound. The cache numbers of the three voices of aula change: their speech is made again.

## 0.53.1

### Patch Changes

- 1f61479: `mix.json` of `aula mix` is a record for the host. For each video it has `files` (the name of each file), `starts` (the start of each chapter and sentence by each prebuilt voice, in seconds) and `player` (what the player of this build reads). aula-cloud keeps `player` and gives it back in `aula-host.json`, and it does not read the times, the scenes or the sounds of a video.
- 2a65071: The predicted times of the sentences are in the folder `aula-times/<version>/` of the asset cache, not in `aula-times/`. Each version of aula reads only its own times, so two projects on one computer can have two versions of aula.

## 0.53.0

### Minor Changes

- 76eedfd: `aula build <out> --prebuilt` speaks the videos during the build and puts the speech in the site, at `aula-speech/<hash>`. The page then plays it: the browser makes no speech and downloads no voice. The voices are those of `theme.narration.prebuiltVoices`, and the asset cache keeps the speech for the next build and for `aula export`.

  A prebuilt player offers only the prebuilt voices of the video, on such a site and on aula-cloud. Before, a video with two or more prebuilt voices on aula-cloud also had the live voices of the page.

- f27ee9a: The manifest of a video bundle (`aula-bundle-<hash>.json`) has no `format`: the player reads only a bundle of its own version of aula, which `aula` gives. The player keeps the picked voice as `{ "narrator": "phonon/hugh" }` in `aula.narrator`. A file of the update notice that does not parse makes the CLI ask npm again.
- b27ed90: In the metadata file of `aula build --json-metadata`, a warning always has its `rule`, and an error has no field `rule`. aula-cloud: the page of a listed project with no published video shows "No video yet".
- f6c5f87: The number of a chapter is `chapterNumber` in the metadata file of `aula build`, in the messages of the player and in the URL of a video page (`?chapterNumber=3&sentence=2`).
- 73bf87d: English narration uses a new model for its phonemes (aula-voice v0.0.4-aula-nn-g2p-en). It reads technical language much better: names from code, file names, tools and abbreviations ("openai", "vite.config.ts", "the read function"). It also reads one letter or one word alone with a mark ("n!"). Some rare names are read worse ("Dijkstra"): give such a name its reading in the lexicon. The first run downloads the new model file (5.8 MB), and aula makes the stored speech of `aula/george` again.
- fb7fdb4: `aula build --prebuilt` and the new command `aula mix <speech> <out>` mix the final sound of each chapter, the voice and the music, for each prebuilt voice. The site has these sounds in `aula-mix/`, and no speech of a single sentence and no stem of the music.

  A page with prebuilt voices plays only these sounds. The speed changes the voice and the music together, with the same pitch. The page has no settings of the pauses and of the music.

- 878ccd7: The page of a prebuilt video loads React, its router and the settings menu after the first picture, or at once when the viewer opens a menu. The controls under the video work before. The head of each page asks for the WebAssembly file that draws the scenes, so it loads while the script loads. A prebuilt video shows its first picture after 0.84 MB and not 1.09 MB (without its sound).
- 41d8ecf: The files of the models that make the phonemes have int8 weights in place of fp16, for English, Portuguese and Spanish (aula-voice v0.0.5-aula-nn-g2p-en, v0.0.3-aula-nn-g2p-pt-br and v0.0.3-aula-nn-g2p-es-419). Each file is about 3 MB, not 6 MB. The training of the models is the same. The phonemes of a rare word can differ, and stored speech stays. The first run of each language downloads its new model file.
- ebd46b7: The player loads MathJax (1.7 MB) only for a video or a thumbnail that draws a formula. `aula build` draws each chapter and thumbnail to find the formulas, and writes the result in the manifest of the video (`formulas` of `aula-bundle-<hash>.json`).
- 4fac3ef: A site of `aula build --prebuilt` has no code and no model that makes speech in the browser: no Phonon program, no weight file, no G2P, no music stem and no `isolation-<hash>.js`, also with `--copy-cdn`. Its pages need no cross-origin isolation, so they load one time on a host with no special headers. On aula-cloud, the full player asks for none of these files, and the app sends no `Cross-Origin-Opener-Policy` and no `Cross-Origin-Embedder-Policy`.

  The npm package does not have the files that make speech in the browser. The metadata file of `aula build` and `aula-host.json` have no `cdn`, and a build of aula-cloud has no step "hosted files".

- 76eedfd: The voices whose speech is made before a person watches are now called the prebuilt voices of a video. The names in the code follow:

  - The theme field `theme.narration.preNarrators` is now `theme.narration.prebuiltVoices`.
  - The error `narrator-not-pre-narrated` is now `narrator-not-prebuilt`, and `voice-not-prepared` is now `voice-not-on-cloud`.
  - In the catalogue, the field `prepare` of a voice is now `cloud`, and its type `Prepare` is now `CloudSpeech`.
  - In the metadata of `aula build` and in the host data, `preNarrators` is now `prebuiltVoices`. In the host data, `narration` is now `prebuilt`.

- 35932c1: aula-cloud: each project has the setting **Visibility**, in **⋯ → Settings**: **Private**, **Public, unlisted** or **Public, listed**. A published video of a public project has the link `/v/<key>`: anyone with the link can watch this one video, with no sign-in. For an unlisted project, nothing lists the videos. For a listed project, anyone can open the page of the project and of each playlist, with the published videos, and a search engine can find them. The page of a published video has the button **Share**, with the link of the video, and in a public project with the code of an `<iframe>`: the player of the video at `<media>/embed/<key>`, for a page of another site. A listed project and its playlists have it too. The host data of a site (`aula-host.json`) has the new field `comment`: the player shows the comment button only when it is true.
- 38fa629: `aula build --prebuilt` and `aula mix` save the scene of each chapter, with its pictures, next to its final sound in `aula-mix/`. The page of a prebuilt video paints these scenes. It loads no engine, no MathJax and no code of the video, on a site and on aula-cloud, and a prebuilt site has no such code. So the page shows its first picture after about 1.1 MB and not 5.5 MB.
- 45385cc: The bundle of a video has its narration script (`<video>/script-<hash>.json`), and the player reads it. It does not make the script again from the chapters, so it downloads the G2P (about 6 MB) only when a voice first speaks in the browser. A prebuilt page never downloads it.

  A prebuilt site has a file with the times of each video by each prebuilt voice, in `aula-speech/`. The player has the real length of the video before any audio loads.

- e2fca42: `aula check` records the scene of each chapter and measures it after gzip. A scene of more than 1 MB is the error `limit-scene`.

  The new rule `heavy-object` of the method warns before that, when the objects that one line shows take more than 250 KB of the scene. Both say what takes the most bytes, and how to fix it.

  A rule can read the size: `TimedChapter` has `scene`.

- 20fa98f: `aula diff` writes one Rust type, `SnapshotDiff`, with serde, and aula-cloud uses the same type for its Changes. Each video and each chapter of the JSON has all its fields. `head` of a video is `true` or `false`: its title card, its thumbnail or its settings changed.
- 20f0379: The site list of `aula build` (`site-<hash>.json`) is one Rust type. Its JSON, its TypeScript type and the parser of the player come from that type, so a new field of a voice cannot be missing from the list.

  - The list has no `paths`: each video in it has its `bundle` and its `manifest`, and the hosted files are in `hosted`.
  - The catalog of the engine is `engine.catalog`, not `engine.site.catalog()`. The arrays of `NarrationCatalog`, `Voice`, `LanguageInfo`, `LanguageFiles`, `MusicTrack` and `MusicInstrument` are read-only.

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

- e477a68: aula-cloud: the home page `/` opens with no sign-in. It shows the listed projects that have a published video, with their playlists and videos, and a search engine can find it. With no such project, it says what aula-cloud is and has the button **Sign in**: this page is the same for each install, and does not say which projects are there. After **Sign out**, the browser goes to `/`, and `/signed-out` is gone.
- 783b6c0: aula-cloud: each person has the level `write` or `admin`. Only an admin archives a project, and only an admin changes a level, on the new page **People**. The server needs the new environment variable `FORCED_ADMIN_EMAIL`: the person with this email is always an admin. The access token of the sign-in must have the claim `email`.

### Patch Changes

- 4cd9652: serde writes the JSON of `aula check --json` and `aula timeline --json` from one Rust type each. The fields and their names are the same. A length with no fraction is `3.0` in the text, and not `3`.
- 4cd9652: aula-cloud: the errors of a refused form are two Rust types, `ProjectErrors` and `TextErrors`, with the TypeScript types and the parsers generated from them.
- 8d11753: The vowels of the voice `aula/george` move faster from one to the next, so a glide ("With only") does not sound like a pitch corrector (aula-voice v0.0.5-george). aula downloads the new weight file (20.3 MB) one time, and makes the stored speech of this voice again.
- 4cd9652: aula-cloud: the input schema of each MCP tool comes from the Rust struct that reads the input. An optional field of the schema takes `null` too, as the server does.
- d3e278e: aula-cloud: the tools `list` and `show` no longer compare the version of aula of a build with the version of the app. `/aula-cdn/<key>` answers 404 for a key that is not in the manifest of the CDN files.
- 3b0022c: The data that a player and its host exchange has no contract number: the host data, the start of the lite player and their messages. A player reads the fields that it knows, and does not refuse a host by a number.
- 7872f24: aula-cloud: a publish at the same moment as a push to its draft waits for the push, up to 10 seconds. On a busy server it could fail with a git error about a lock.
- 9e0d174: A prebuilt video that a person opens again in a private window of Chrome plays, and no longer stops on the error screen "the answer has not the … bytes of the file".

  The requests for the parts of a sound do not use the HTTP cache of the browser. Chromium could end the answer of a part too soon when its cache in memory had another part of the same file. A person who opens the video again downloads the sound again: about 2.9 MB for each minute.

- 6fd0d71: aula-cloud: the settings file has two new settings, `databaseFileName` and `repositoriesFolderName`: the names of the database and of the git folder in `data`. To start with no data, write two new names and empty `builds`. The old data stays in `data`.
- 97a44ef: The scene of a chapter has the hash of each picture that it shows, not the picture file. `renderScene`, `renderChapter` and `renderThumbnail` give `scene` as an object: `bytes` is the scene, and `pictures` has each picture file with its name, the SHA-256 of its bytes. The types are `SceneFile` and `ScenePicture`.

  The rate of the chapter card is a built-in rate, so a scene has no table for it: each scene is up to 32 KB smaller.

- 71a1b42: The engine shapes the words of the captions one time, and the player draws a caption from that data in the sampler (8 KB more after gzip), with no font. The worker that draws the frames no longer loads the engine for a caption. The captions look the same.
- e70aa79: `seconds` of a chapter and of an item is always a number in the snapshot of `aula check --snapshot`, and so is `seconds` of a chapter and of a paragraph in the JSON of `aula diff`. Before, the types also permitted `null`, which no command wrote.
- 6dcfae8: A page with prebuilt voices asks for the final sound of a chapter in chunks of 10 seconds, and does not wait for the full chapter. It plays when the first 2 seconds are there. A seek asks for the sound at the new place first.

  The web host of a site of `aula build --prebuilt` must answer range requests (`206`).

- 0ca03ee: The Rust module that draws the frames of a prebuilt video now also makes the times of its chapters, cues, clips and captions in seconds, with the function that the engine uses for a drawn video. Before, the TypeScript of the player added the lengths of the chapters and divided by the sample rate. The times are the same. The module is 6 kB larger (3 kB with gzip).
- 502666a: The voice engine reads only a model with `unvoiced_noise` 4000 and `breath_noise` true, as the three aula voices have. Their sound is the same.

## 0.52.1

### Patch Changes

- a4f3dc9: `aula build` writes the cache number of each voice in the site list. Without it, each page of the player stopped with "the site list does not match this page". The site list now gets each field of a voice from the one definition of a voice, so it cannot miss a new field.

## 0.52.0

### Minor Changes

- 4cbefde: The page **Activity** of aula-cloud has a list for each day, such as **Today** and **Yesterday**, and each row starts with its hour. The days and the hours are in the time zone of the browser. A row is a link to the draft, the project or the video that it names. The same action many times in a row, such as the pushes of an agent to its draft, is one row with the number of times, so it does not fill the page.
- 4c0b7ee: aula-cloud: an agent writes a comment on a published video when the person asks for it, with the new tool `write_comment`. The agent can take back a comment that it wrote (`archive`), but never a comment of a person. The page of the video says if a person or their agent wrote each comment.
- 62eecaf: aula-cloud: an agent works with the review threads of a draft for a person. It reads them (`threads`), answers and closes one with the commit that does what the thread asks (`answer`), and starts one when the person asks for it (`start_thread`). It can take back a thread that it wrote (`archive`), but never one that has a message of a person. An open thread has the button **Ask agent**, which gives a prompt for the agent. The page **Activity** says if a person or their agent did an action.
- e8590e1: The page of a draft in aula-cloud has the button **Ask agent** in place of the buttons that changed the list of its comments, and a person closes a comment only with a text. **Ask agent** gives a prompt to copy. The agent looks if the draft does what the comment asks, corrects the draft, and adds the comment to the list with the tool `fixes`. Only this tool changes the list. **Close** below a video opens a dialog that asks why. aula-cloud keeps the text in the new column `closed_text` of `comments`, and the page Activity shows it. A comment then always gets an answer: the draft that fixes it, or the text of the person who closed it.
- 2ee95e2: aula-cloud: the new MCP tool `warnings` gives all the warnings of a build as typed JSON, one page of 50 at a time, with the number for each video and rule and the filters `video` and `rule`. `list` and `retry` give only the number of the warnings. The page of a build shows its warnings in pages of 10, and the box of its errors has a maximum height.
- 1315559: aula-cloud: the video in a card of a chat has the comment button (the speech balloon), when it is published or in an open draft. The person writes a text below the video, and the card sends it to the chat as a message: the agent writes the comment, or starts the thread on the draft. Each pause of the video tells the agent the time and the sentence.
- 0b73d5a: aula-cloud: the card of a video in a chat is the video, as wide as the card, and one thin row below it. The row has the title, what the video is (an open, published or closed draft with its name, or the published video) and one button. The button of an open draft is **Review and publish**, and it opens the page of the draft. The button of each other video is **Full player**, and it opens the page of the video.
- 4a3e490: aula checks the types of the videos. Each command that loads the videos starts the check at the entry of `aula.json` and follows the imports. A type error stops the command, with its file, its line and the code `TS<number>`. There is nothing to install or to set. `aula install` no longer installs `typescript` and `@types/node`.
- ddc74f6: The database of aula-cloud has a new table, `activity`, and the web app has a new page, **Activity**. The server writes one row for each action in a project: a new project, a rename, an archive, a push, a publish, a close and a retry. The page lists the actions of all the projects, newest first, so that each person can see who did what and when. The home page always has the tabs **Projects** and **Activity**. A row keeps the names of its time: after a rename, the older rows show the old name.
- 5601d56: aula-cloud has a dark mode on every page, and the player in it always has the same mode as the page. The menu of the person has a new setting, **Appearance**: Automatic, Light or Dark. Automatic follows the computer, and it is the default. The browser keeps the choice.

  In aula-cloud, the player has no setting **Appearance** of its own. The player of a static site keeps it.

- af57c7f: The player saves each setting under one name, for example `aula.speed`, on every site. In aula-cloud, a viewer keeps the volume, the captions and the speed when a video gets a new version. The sites on one host, for example the sites of two languages, now share the settings of a viewer.
- 187f3ba: A person writes a comment on a published video in aula-cloud. The player has a new button in its controls, a speech balloon. It pauses the video and opens the dialog **New comment**, with the time and the sentence of that moment. Two arrows select the sentence before or after. The list below the video shows each open comment with its time, and a click on the time moves the video to the sentence. On the video of a draft, the button opens the dialog **New thread**: it starts a thread of the draft, and its text starts with the title of the video, the chapter and the sentence. There the list says which comments the draft fixes. The page of a project shows the open comments of the videos that were deleted. The button is only in aula-cloud: a site of `aula build` does not have it.
- 0b61369: aula-cloud: the dialogs "New comment" and "New thread" are beside the video and do not cover it. The video plays while the dialog is open, and the two arrows of "New comment" move the video. The list below the video has each sentence one time, with all its comments. A click on a sentence moves the page to the video, and the new button "Back to the comment" goes back to the same place in the list.
- 6147c38: The "…" menu of each video in aula-cloud has a new item, **Download video**. It opens a dialog with a prompt to copy for your agent. The agent then makes an MP4 file of the video and gives it to you. The dialog also says what else you can ask for: burned-in subtitles, a separate .srt file, no subtitles or a higher resolution. aula-cloud does not make the file, so you need an agent to get it. The instructions of the MCP server now tell the agent the command that makes the file, `aula export`.
- 13ec040: aula-cloud: people write review threads on a draft, and a draft with an open thread cannot be published. The page of a draft has a new tab, **Threads**: a person starts a thread, answers, closes it with a text, or opens it again with a text. The threads of a published draft and of a closed draft stay on the page, and do not change.
- 8c2bb84: The rule `file-names` checks only the names of code files: `.ts`, `.tsx`, `.mts`, `.cts`, `.js`, `.jsx`, `.mjs` and `.cjs`. It does not check other files, for example a `Dockerfile`, and it does not check folders. A kit can give a style to other files with a pattern, for example `"**/*.svg": "snake_case"`. The field `files` of `RepositoryFacts` has only files: `RepositoryFile` has no `kind`, and the type `FileKind` is deleted.
- ff68f9f: Narration in English, Portuguese and Spanish uses new models for its phonemes. They read a letter as a letter ("Option A", "El plan A"), and they read right some words that were wrong. The first run of each language downloads its new model file (about 6 MB). "No." before a number does not end a sentence, and in Spanish it is "número" ("la figura No. 5").
- b138841: The web app of aula-cloud shows the version of aula and the ids of the voices only in the new **Info** dialog. It opens from the "…" menu of a draft, a version, a commit and a build. The pages and the video card in the chat do not show them.
- be64254: The player keeps the volume and the mute in the browser, under the key `aula.volume`, and reads them when a page opens. A person sets the volume one time for all the videos of a site. A person who muted the sound finds the next video muted.
- 6630669: `theme` in `aula.json` takes only the relative path of a module, and the default export of that module is the theme. A kit is a folder of modules that a video imports with a relative path, for example `import { kit } from "../shared/my-kit/index.ts"`.

  An entry module or a theme module with no default export gives one error at that module, with its fix.

  aula-cloud installs only the packages of npm, so a kit that was a local package worked on a computer and failed after a push. A kit that is a module needs no install.

  The tradeoffs:

  - `theme` does not take the name of a package. To use a theme of a package, export it from a module: `export { theme as default } from "a-package";`.
  - aula finds a package only in `node_modules`. It does not read `pnpm-workspace.yaml` or `workspaces` of `package.json`.
  - aula does not check the types of a linked package: it is a package as any other. It checks the types of each module of the repository.
  - `theme` of `RepositoryFacts` always has a value.

- db2d868: aula-cloud: each build stores when each sentence starts with each voice that it prepared. The player tells the page and the card which voice it has (`aula-narrator`), and the comments show the time of that voice. The tools `write_comment` and `comments` take `narrator`. So a time that a person reads in the player is the time of the correct sentence, with each voice. With a voice that the browser speaks, or with changed pauses, the page shows the chapter and no time. The first line of a new thread has the chapter and no time.
- 41ce4f3: Brazilian Portuguese narration reads its text with aula-voice's own neural G2P, in place of eSpeak NG. The first Portuguese run downloads its model file (about 6 MB). The phonemes of a Portuguese reading (`pronounce`, the video lexicon) use the symbols that `aula tokens --language pt-BR` shows now, and a reading with another symbol is an error. `aula check` gives a Portuguese video the note `unknown` for a word that the G2P does not know, and the note `unsure` for a word whose phonemes the G2P is not sure of, in place of the one note `missing-data`.
- 0d1a468: Spanish narration reads its text with aula-voice's own neural G2P, and eSpeak NG is not in aula now. The first Spanish run downloads its model file (about 6 MB). The phonemes of a Spanish reading (`pronounce`, the video lexicon) use the symbols that `aula tokens --language es` shows now, and a reading with another symbol is an error. `aula check` gives a Spanish video the note `unknown` for a word that the G2P does not know, and the note `unsure` for a word whose phonemes the G2P is not sure of. The note `missing-data` does not exist now. The license of `@beff/aula-cli` is MIT, because the GPL code of eSpeak NG is gone.
- 07181a0: aula has no draft videos: `check`, `build` and the other commands use each video in `videos`. The field `draft` of `AulaVideo` and the option `--include-drafts` are removed, and each gives an error. To keep a video out of a site, remove its line from `videos` and its import. Keep work that is not complete on a branch.
- da03101: This removes the **Next** button at the end of a video and the **Next playlist** button on the page of a playlist. A person chooses the next video in a list: on the home page or on the page of a playlist. The page of a video has a link to the page of its playlist.
- 282e645: A video can no longer change the mode or the accent colour of the player: `mode` and `page.accent` are not in the theme, and the error `accent-contrast` is gone. The types `Mode`, `ColorPair` and `ColorPart` are gone too.

  - The page is light or dark as the computer is, or as the person who watches chose.
  - The tabs, the selected chapter and the focus ring have the accent of aula, for each video.

  A video still chooses all the colours of its own picture, with `theme.picture`.

- a43a501: aula-cloud: a push is refused when its newest commit is already in another draft or in a published version. The refusal names the draft or the version. Then each video link has one draft: before, a page or a card could show another draft than the one that you pushed. To start a second draft from a draft, make a commit first.
- bb8fd38: The player hides the **Narrator** setting in aula-cloud when a video has only one narrator. The video always plays with that narrator, also when the viewer picked another voice on an earlier video. The button "Use George" shows only if George is one of the voices of the video. To give the viewer a choice, add a second narrator to `preNarrators`.
- fea3f53: `aula build --json-metadata` writes pages only for the videos, and the web app of aula-cloud shows the playlists. The player in the frame of aula-cloud shows one video and has no link to another page.

  - **The build**: with `--json-metadata`, the site has no page at its root and no page of a series. The metadata file is of contract 2: each series has its `id` and its `description`, and `warnings`, `rule` and `titleSeconds` are always there.
  - **The web app**: a bar over each video has the name of its playlist and the place of the video in it. The name opens the new page of the playlist. A move between videos is a move of the web app, so the address, Back and a reload are always of the video that the person sees.
  - **The addresses**: a playlist has an address in the web app, for the published videos and for a commit. A link `/r/<address>/@<commit>/` with no video is not found.

  A move from one video to another loads the player again. The site of `aula build` for a static host keeps its pages.

- 0ec1b5a: The web app of aula-cloud shows the number of open drafts of each project, on the home page and on the tab **Drafts**. The home page has **Connect your agent**, with the steps for Claude and for Claude Code. Each playlist and each video has a "…" menu with prompts to copy for the agent.
- 1a2c793: The player keeps the open slide, the Markdown view and the chapter of the article in the page, not in the fragment of the URL. The URL has only the path of the page. **Markdown** is a button of the view switch. A load of the slides opens the first slide, and a link cannot open one slide or one chapter.
- 19ab6f8: aula-cloud: the id of a project is a UUID, and its addresses are rows of the new table `project_addresses`. One address is the main one, and `Server::project_at` finds the project of an address. The new table `projects` has the name and the archive of each project, in place of `repository_names` and `archived_repositories`, and the column `repository` of `builds`, `drafts` and `git_tokens` is now `project`. **Rename** of a project changes its name and its address. Pages and video links of an old address redirect to the main one, and git and the MCP tools take each address. The tool `remote` has the argument `address` in place of `repository`.
- 9247a18: aula-cloud: a published draft is finished. A push to it is refused, and git shows the commands that put the new commits in a new draft. Before, the push opened the published draft again with no message. A push still opens a closed draft again.
- a690e4c: aula checks the file that an import with the name of a package finds. When the file is not in a package or in the folder of `aula.json`, the import is the error `import-outside`. Before, `import video from "a-kit/../../../other/index.ts"` gave a site with no chapters and no error.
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

- 0f22d7a: aula-cloud shows the open threads of a draft first, with a button that starts a new one, and a closed thread is one line until a click. The video of a draft shows the threads below it, so a new one is in view at once.
- cc1f3ae: `aula timeline` ends with the length of the video, with its title card: `Length: 4 min 52 s (title card 5 s)`. The line of each chapter gives its start in the video. `--json` has the same values. To find the length, you do not need an export. The length is on the predicted clock, so the file of the real voice can differ by about 1 %.
- 00de2be: aula-cloud keeps comments on the videos, in two new tables. `comments` has the comments, each with the sentence that the narrator said. `fixes` has the comments that each draft fixes. Two new MCP tools use them: `comments` gives the open comments of a project, and `fixes` sets the list of a draft. The publish of a draft closes the comments of its list. The page of a video shows its open comments below the video. The page of a draft and the tool `list` give a warning when the draft removes a sentence that has an open comment. The draft can be published: the comment stays open, and the page of the project shows a warning on the video. The page Activity has a line for each comment that a person writes or closes.
- 1cc2a69: In aula-cloud, a click on a time in **Changes**, on **Watch the chapter** or on a chapter in a list of videos opens the video at that sentence or chapter, paused, with the narrator of the viewer. The link has the place (`?at=loans.2` is the second sentence of the chapter `loans`), and the page removes it from the address bar at once. **Changes** shows the time in the video, not the time in the chapter. A sentence or a chapter that a draft removes has no link. Back to a video loads its player one time, not two times.

### Patch Changes

- 5a65da2: aula-cloud: in the card of a chat, **Cancel** closes the text box of a comment also while the chat did not answer yet.
- 4762d9d: aula-cloud: the text box of a comment in the card of a chat is one row, as high as the row that it replaces, and it grows with the text. A press on the time shows the full sentence. After the chat takes the message, the card says **Sent to the chat** for four seconds.
- d4fd5e8: A chapter with no `metaphor` or no `timeline`, or with a value of the wrong type, gives an error at its `AulaChapter` call. The error names the field and has a fix.
- 8e55dba: aula-cloud has the public route `GET /health` for probes. It answers 200 when the server can read its database, and 503 when it cannot.
- ab57930: aula-cloud: the state of a sign-in that is not complete moves from the database to encrypted values. The registration of an MCP client is in its client id, which is in the URL. The request of the client is in the form of the consent page, then in a cookie. The tables `oauth_clients` and `oauth_requests` are deleted. The server keeps the settings and the keys of the sign-in provider in memory for 5 minutes.
- 0d1a468: The voice `aula/dora-es` has a new model (aula-voice v0.0.3-es-419), which reads the phonemes of aula-voice's own Spanish G2P. aula downloads the new weight file (20.3 MB) one time.
- 41ce4f3: The voice `aula/dora-pt` has a new model (aula-voice v0.0.2-pt-br), which reads the phonemes of aula-voice's own Portuguese G2P. aula downloads the new weight file (20.3 MB) one time.
- 83d6b39: aula-cloud: the number of items in a list decides if its placeholder shows, and nothing else. The Code tab of a project with nothing published says so. The code diff of a draft shows while its build runs. The Watch link of a removed video opens the version that has it. The card of a published version names the version. The list of all builds leaves out archived projects before it takes the 50 newest.
- a4d661d: The G2P, which turns the text of the narration into phonemes, reserves its memory one time, when its model loads. Before, it reserved memory again for each longer sentence. A text of more than about 250 words with no sentence end is now an error: before, the limit was about 1,000 words.
- ba90ccd: In aula-cloud, a click on the time of a comment before the narration is ready keeps the video at that sentence. Before, the video went to the time of the estimate, and could show the sentence before it when the narration came.
- 64be101: In Firefox, an arrow of a playlist row moves the cards to the end also while the thumbnails of new cards appear.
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

- 2541d94: aula-cloud: the tab **Deployments** is gone, on the home page and on the page of a project. In **Builds**, the row of a published version shows the draft that it published and the number of the version, for example `ana/bonds · version 3`.
- 379f98a: On a phone, the centre button of the player shows only the pause icon while the video plays. It showed the play icon and the pause icon together.
- dc73c64: The engine converts all times between seconds, samples and frames with one clock and one rounding rule, also for the music, the camera, the speed of the player and the sync check of `aula export`. The type `NarrationCatalog` has `frameSeconds`, the seconds of one frame.
- f6155df: The seven SQL files of the database of aula-cloud are now one file with the tables as they are. Before aula v1, a change of the tables edits this file, so there is no code for an old database. The tradeoff: each change of the tables needs a reset. **This version needs a reset of an aula-cloud install**: new, empty volumes, with no projects and no videos. With the old volumes, the server does not start, and its error says so.
- 0eab47a: The player checks the whole manifest of a video bundle. When a field is missing or wrong, the player refuses the bundle, and the error names the video.

  `aula check --snapshot` writes a time that is a whole number as `4.0` and not as `4`. The value is the same.

  `TRACKS` of `@beff/aula` has the tracks in the order of the music library: `"major-125"`, `"minor-94"`, `"major-107"`.

- da3d45e: A font file that is too large has the same error text as a picture: `fonts: "fonts/big.ttf" is 10.5 MB, and the limit is 10.0 MB`. aula gives the error of a picture or a clip that is too large before it reads the file.

  aula-cloud: a build with a sentence pause from `0.000001` to less than `0.00001` seconds no longer fails with `wrong cue hash`.

- 49b1cd5: The server of aula-cloud saves the refresh token of the sign-in provider (for example Keycloak) for the web app too, in the new table `sign_ins`, and asks the provider one time each hour if the person still has access. The table `sessions` is deleted. The cookie of the web app, the tokens of an MCP client, the git tokens and the video links each point to a row of `sign_ins`, and one function, `renew`, checks them all. A person stays signed in until the person signs out, the provider refuses, or nobody uses the sign-in for 90 days. When the provider is down, the person sees "try again" and stays signed in. A person who is removed at the provider loses the access in one hour at most.
- 70c2802: The components of the page of a playlist and of the link to a playlist move from the player to `aula-ui`, the component library that the player and the web app of aula-cloud share. The web app of aula-cloud can then show the same page. The pages of the player look the same.
- 66e85e4: The code of the `aula` command and of the player calls the folder with `aula.json` a repository, not a "workspace": "workspace" is also the name of a group of npm packages. One error text changes with it: "…, which the repository does not have". The temporary folder of a bundle is `aula-repository-…`.

  The function that bundles a repository gets esbuild from the capabilities of the run, not as a parameter: its type now shows that it starts esbuild. The commands work as before.

- 0b904f4: The player and the `aula` command keep each value of a run in one place. A video, a page and a command stay the same.
- 5d79472: aula-cloud: the cookie `aula-login`, which keeps a sign-in of the web app until the person comes back from the sign-in provider (for example Keycloak), is encrypted. It works for that sign-in only, for 10 minutes. When the provider is down, a sign-in and **Sign out** answer 503 with "try again", not 500.
- d4bdd8f: aula-cloud: the cookie of a sign-in that runs has a name from its `state`, and the request of an action that needs a sign-in goes back to the page that sent it. Two tabs of a browser can now sign in at the same time: before, the first tab that came back got "The sign-in took more than 10 minutes, or it started in another browser". A person who presses a button after their sign-in ended signs in and comes back to the page of the button: before, they got an empty page with the status 405.
- e8b2240: aula-cloud: the Videos tab of a project shows the steps to a first video until a video is published. Before, the first draft removed the steps and the tab was empty.
- a278c11: aula-cloud: after a person closes a thread of a draft, or opens it again, the focus goes to the heading **Open threads**. Before, it went to the first button of the list, for example **New thread**.
- a1953a9: aula-cloud: an error page about an unknown or archived project says "project", not "repository". An error at `/app/` has `Cache-Control: no-cache`, so no cache keeps it.

## 0.51.0

### Minor Changes

- d3298e2: A voice has one id, no matter who speaks it: `aula/george` and `phonon/zoey` are the same names in a browser, in `aula export` and on aula-cloud. A video with no `theme.narration` builds on aula-cloud, with the voice of aula. The Narrator dialog of a video on aula-cloud shows each voice one time.

  `aula check` gives `voice-not-prepared` when `aula.json` sets `cloud` and a pre-narrator is not a voice that aula-cloud prepares. In the catalogue, a voice has `family` and `prepare`, and the types are `Family` and `FamilyPhonemes`.

- 3e345c3: aula-cloud: each page has one link to the level above it, beside the mark of aula: `‹ Projects` or `‹ Project <name>`. The "…" menu of the top bar and "Switch project" are gone. On a video of a draft, the bar says that it is a draft that is not published, and **Review and publish** opens the draft. Each page says what its name is: a project, a draft, a version or the changes of a video. Rename and Close of a draft are in the menu beside **Publish**.

## 0.50.0

### Minor Changes

- 9e1b83a: English narration reads its text with aula-voice's own neural G2P, in place of misaki. The first English run downloads its model file (about 5.8 MB). The phonemes of a reading (`pronounce`, the video lexicon) use the symbols that `aula tokens` shows now: `eɪ`, `aɪ`, `əʊ`, `aʊ`, `ɔɪ`, `æ` and `ə` in place of `A`, `I`, `Q`, `W`, `Y`, `a` and `ᵊ`. A reading with another symbol is an error. Greek letters and more symbols of mathematics are said as words by every English voice. `aula check` gives the note `unknown` for a word that the G2P does not know, and the new note `unsure` for a word whose phonemes the G2P is not sure of. Each note has the phonemes of the word. The error `limit-narration-text` is gone. The type `NarrationCatalog` has `textModels`, the files of the G2P.

### Patch Changes

- a4d9ed9: aula-cloud shows the same length of a video on its pages as in the player: the snapshot of a build has the length of the title card.
- d31a9e9: The breaths of the voice `aula/george` have no metallic ring (aula-voice v0.0.4-george). aula downloads the new weight file (20.3 MB) one time.
- 9e1b83a: The voice `aula/george` has a new model (aula-voice v0.0.3-george), which reads the phonemes of aula-voice's own G2P. aula downloads the new weight file (20.3 MB) one time.
- 9e1b83a: The engine can read the model of a voice that names its G2P (`"g2p": "aula-en"` in its `config.json`).
- 18d1fba: A new repository of `aula install` works as the method says. `aula install` writes a `package.json` with `"type": "module"`, so that `tsc --noEmit` has no error on a lazy chapter or thumbnail, and a `.gitignore` with `node_modules/`. It does not change a file that is there. `aula install --repository <folder>` makes a folder that is not there. The documents run each command as `npx aula <command>`, and "Where to look" of METHOD.md gives a command that finds each signature of the API.

## 0.49.1

### Patch Changes

- ecdaa15: The pages of a site load a smaller engine. `@beff/aula` does not export the type `PageMusic`: no function used it.

## 0.49.0

### Minor Changes

- 88a5a59: The metadata file of `aula build --json-metadata` has the warnings of `aula check`, each with its video, its chapter, its fix and the name of its rule. aula-cloud gives them to the agent in `list`, and shows them on the page of the build. In a repository with `"warningsAreErrors": true`, the file now has each warning as an error.
- 6371be0: The captions break their lines with a list of small words for each language, in English, Portuguese and Spanish. A Portuguese or Spanish video no longer downloads a tagger of 6.4 MB, and `aula build --copy-cdn` no longer copies one. Some lines break at another word than before.

  The type `NarrationCatalog` has no `taggers`, and the type `LanguageFiles` is removed.

- 2ec0c56: `cloud-aula/george` is a cloud voice: the voice `aula/george`, which aula-cloud narrates in the build. `aula narrate` speaks it itself, and asks no speech server.
- f4895d0: The command `aula dev` is removed. To show a video on a computer, the agent builds the site and serves it with a static file server:

  ```sh
  npx aula build ../dist
  python3 -m http.server --directory ../dist
  ```

  The agent gives the person the link. After an edit, the agent runs `aula build` again and tells the person to reload the page.

- f4895d0: aula is now a native program for Linux (x64 and arm64) and for macOS 15 or later on Apple silicon. On Windows, it runs in WSL. Apart from the changes in this list, the commands, their arguments, their output and their exit codes stay the same.

  The package `@beff/aula-cli` does not have the program and does not download it. Its `aula` command runs `aula-<version>` from `PATH`, for example `aula-0.49.0`. When the program of its version is not there, the command prints the address of the release and what to do:

  1. Download the file for your system (`aula-<version>-linux-x64.tar.gz`, `aula-<version>-linux-arm64.tar.gz` or `aula-<version>-macos-arm64.tar.gz`) and `SHA256SUMS` from the GitHub release of the version.
  2. Check the SHA-256, unpack the file and put the program on `PATH` as `aula-<version>`.
  3. Run the command again.

  The file also has the licenses of all that is in the program, in the folder `aula-<version>-licenses`.

  Do this one time for each aula version, also in the CI of a repository. Projects with different versions of aula work on one computer.

  The code of a video and of a kit does not run on Node: an import of a Node module is an error that names it.

- 4c25587: The URL of a video has no time: the player does not read or write `?t=<seconds>`. When a page loads again for a new version of the site, its video starts from its start.
- 98dd827: A server can run the `aula` program for the repositories of other people. With the environment variable `AULA_SERVER`, the code of a repository reaches only the folders and the addresses that the server gives, it starts no other program, and it has a limit of memory and time. Contract 1 of building and playing a site has the variable. Without it, the program works as before.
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

### Patch Changes

- 09dec67: A click on a video opens that video, also while the page loads again for a new version of the site. Before, the page of the playlist could come back and the click was lost.
- c7b379d: The player no longer freezes the tab in Firefox when the sound starts, for example at the first click on the page. The cause is a defect of Firefox before version 164. In these versions, the picture can be ahead of the sound by the delay of the sound output.
- 1861f01: The voice `aula/george` has a new model (aula-voice v0.0.2-george). Its /s/, /t/ and /f/ sound less metallic: above 4 kHz, the unvoiced sounds are real noise. Word times change by a few hundredths of a second. aula downloads the new weight file (20.3 MB) one time.
- d83ebba: aula says when it is out of date in each repository that has aula in its `node_modules`, also when another `aula` runs the command, for example with `npx`.

## 0.48.0

### Minor Changes

- 6d43f88: aula-cloud gets the player of a video from npm, one time for each version of aula. The player files are at `/aula-npm/<aula version>/`. A build with an aula that aula-cloud already has does no work for the player, and a repository cannot change its player. The package `@beff/aula-cli` lists the files of its player in the field `aulaPlayer` of its `package.json`, and `aula build --json-metadata` does not write `npm`.

  Reset the install of aula-cloud and build the videos again with this version of aula.

- a08de85: The pages of the player around the video have a new design, the same as aula-cloud: the panel beside the video, the article, the slides, the page of all videos, the page of a playlist, the dialogs, the loading screen and the error screens. The video and its controls stay the same.

  - The page of a video has no list of the other videos. A link above the title goes to the page of the playlist, also in the article, the slides and the Markdown.
  - Markdown is a view beside Video, Article and Slides.
  - In dark mode, the text of the main buttons is easy to read, also with an accent that a video sets.

### Patch Changes

- 177b8f7: A video that opens at a time (`?t=<seconds>`, or after the page loads a new version) stays at that time while the page builds the video. Before, the time could move a little when the length of an earlier chapter changed.

## 0.47.0

### Minor Changes

- 4903b7f: `aula dev` starts a local server that plays the videos of the repository in the browser. When a file changes, the page shows the change. `aula build <out>` writes the site: the videos as plain files for any static host.

  The commands `aula web` and `aula site` are gone: use `aula dev` and `aula build`, with the same options.

- fa1e58a: `aula export` has the option `--host-url <url>`, for a host of aula-cloud. The host gives the finished audio of a cloud voice, and keeps the video of each chapter. The command draws only the chapters that the host does not have.
- e707b79: The English aula voice is now `aula/george`, a British male voice (aula-voice v0.0.1-george, taught by Ming-3.0-tts, MIT). It is the default voice of `en`. `aula/emma` is removed: change `aula/emma` to `aula/george` in your themes. The weight files of the three aula voices are new (20.3 MB each): aula downloads them again one time.
- 28b8298: The music is easier to hear, and it is at the same distance under each voice. aula measures the loudness of the narration, and puts the music 26 LU under it while the narrator speaks, and about 16 LU under it in a long pause. In the player's Music panel, "Level (dB)" is now "Under the voice (LU)". The player ignores a music mix that it kept before this version: set it again.
- fa1e58a: The snapshot of `aula check --snapshot` and `aula build --json-metadata` changes when the drawing of a chapter changes: its shapes, its colours, its moves and its camera. It also changes with the notice, the captions, the language and the reading of the title of the video, and with the place of a clip. Before, `aula diff` showed no change for these.

### Patch Changes

- 2cb7a1b: The name of each file of aula's CDN has a hash of its content: `<name>-<hash>.<ext>`, for example `aula-voice-<hash>.avw`. The files below `aula-cdn/` of a site have the same names. aula checks the full SHA-256 of each download.
- fa1e58a: A chapter is a whole number of frames long: it can have up to 1/30 second more silence at its end. A change of one chapter no longer moves the frames of the chapters after it.
- 595c392: The name of each script of the player has a hash of its content (`aula-npm/assets/index-<hash>.js`), and the folder of the build is gone. A host can keep each file with a hash in its name for one year, and asks again only for the pages and `llms.txt`. `aula dev` and aula-cloud send these headers.
- 4684c1d: The bug report of the player names the commit of aula that the release was built from.
- 9543cea: The names of more files of a site have a hash of their content: the player lite (`aula-npm/lite-<hash>.html`), the license texts (`aula-npm/third-party-licenses-<hash>.md` and each file in `aula-npm/third-party-licenses/`) and the service worker (`isolation-<hash>.js`). New content has a new name. A browser that has the service worker of an earlier build gets the new one when no page of the site is open.
- 121c449: The Info dialog of the player shows the name of the voice that speaks the video, as the Narrator row shows it. It does not show the versions of aula and aula-voice, the commit or the voice id. The bug report still has them.
- c5f4fce: The player of a site on aula-cloud does not ask for change events. The browser console has no 404 error for `changes`.
- dc2af9b: A row of videos has an arrow at its left edge too, when it has videos past that edge. The new arrow moves the row back.
- 179a38e: In a site of `aula build`, the site list and each file of a video bundle (the manifest, the code, the source maps and the media files) have the hash of their content in their names. Only the pages and `llms.txt` have fixed names. A host can keep all the other files for a long time. The code of a video still names a media file by its path in the repository.
- 3daaacf: An open page of a site of `aula build` takes a new version of the site by itself. When a person opens another page, or a file is missing, the player compares its version with the server, and the browser loads the page in full if they are different. The video, the view and the time stay. A file that is missing in the same version shows its URL on the error screen. A link with `?t=<seconds>` also starts at its time when the video is not built yet.

## 0.46.0

### Minor Changes

- 1f1e3b1: aula-cloud builds only a repository whose `aula.json` sets `cloud`: the step `site` refuses another with `aula.json has no cloud: set "cloud": "<APP_URL>"`. A cloud build pre-narrates only cloud voices. A local voice (`aula/…`, `phonon/…`) narrates live in the full player, so its cues are work and storage for nothing. When `aula.json` sets `cloud`, `aula check` and `aula site` refuse a local voice in `preNarrators` with `cloud-local-pre-narrator`. The narration step of aula-cloud and the MCP tool `narrators` refuse it too, before any narration. The web app offers only cloud voices as narrators. The examples and the error hints name only cloud voices.

## 0.45.0

### Minor Changes

- 020624f: aula-cloud stores and serves each file of a site by the first folder of its path. The player in `aula-npm/` is public at `/aula-npm/<id>/` and at `aula-npm/` of each site. aula's CDN files are public at `/aula-cdn/<key>` on the app and the media origin. Every other path is behind sign-in. In R2, the player is at `npm/blobs/<sha256>` and `npm/<id>.json`, and a CDN file at `cdn/<key>`.

  The metadata file of `aula site --json-metadata` (contract 1) names the player as `npm` (`id` and `lite`) and the CDN files as `cdn`. The host data `aula-host.json` names the base URL of the CDN files as `cdn`. A build sends `aula-npm/` only when the install does not have the player `npm.id`, and the Worker refuses a player whose files do not have that id. With `cloud` in `aula.json`, the CLI and the pages load the CDN files from `<cloud>/aula-cdn/<key>`.

- 3c2425f: Set the initial narrator with `theme.narration.narrator`. List the voices a host prepares in `theme.narration.preNarrators`. The list defaults to the initial narrator alone. `aula check` reports `narrator-not-pre-narrated` if the list omits the initial narrator.
- 64cd073: Select cloud voices for builds in `aula-cloud.jsonc`. When `aula.json` sets `cloud`, choose an enabled cloud voice as the initial narrator and include it in the prepared voices. Both players use the saved audio.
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

- 1fb50bc: `aula site --narration` now only turns narration on. It takes no URL.

  `--narrator-url <url>` is the base URL of the narration service of the host. It needs `--narration`. `--narrator-url` without `--narration` is a wrong argument.

  The host command is:

  ```sh
  aula site dist --narration --narrator-url <url> --json-metadata aula-build.json --thumbnails <folder>
  ```

### Patch Changes

- b3caca7: Check for unused and unreachable code in the TypeScript packages. Video and kit code keep the same checks.
- 49bbd00: The player, the playlist and the pages of aula-cloud draw each icon from one `Icon` of aula-ui. A name that is not in the list is a type error. Each icon is an inline SVG.
- 306b6c8: Show each prepared voice once. When a site lacks the initial voice, show an error and let the viewer choose an available narrator.
- b50ee9c: The Changes section of a draft and of a version reads as text: the narration with its changed words, and a Picture changed mark. The snapshot has a picture hash, and `aula diff` gives paragraphs.
- 699bb6f: Every tab of the aula-cloud web app has an icon. The shared Tabs component requires an icon on each tab. The Code tab uses a code icon.

## 0.44.0

### Minor Changes

- 296de1a: aula-cloud and the aula of a video talk through contract 1, which has a build API and a player API. Refer to `reference/build.md` of `@beff/aula-method`.

  - `aula build` needs both `--json-metadata <file>` and `--narration <url>`. Its first request to the narration service is `POST /start` with the contract, the version of aula and the language. A refusal stops the command with one line.
  - The metadata file is a union on `result` (`"built"` or `"failed"`). A built site gives each fact as a named field: the videos and their pages, the series, the player files with their SHA-256, the hosted files, and the cloud voice.
  - `dist/` has no `aula-cloud-voice.json` and no `aula-cue/` folder. The host gives the player its host data at `aula-host.json`, and the card gives the lite player the `aula-lite` element.
  - The command `aula narrate` is removed. Use `aula build`.

  This is a breaking change: aula-cloud refuses a build of an older aula with one line, and an install must deploy again with its data deleted (ADR 27).

- a5addd5: The voices of aula-cloud have real ids: `cloud-aura2/pandora` (en), `cloud-aura2/aquila` (es) and `cloud-gemini/kore` (pt-BR), in place of `cloud/voice`. The page data of a site has a new field, `narrator`: `aula build --narration` writes the voice of the build there, and `aula site` writes `null`. The player starts with that voice, "Use recommended" gives it, and the dialog of the voices lists it first. A voice that the viewer picked stays. On aula-cloud, a video speaks the cues of its build at once: the player downloads no voice model. The narration service of aula-cloud has a new request, `GET /narrator`, that gives the voice id.
- 7ac9095: Each aula voice now has a speaker name, and each language has a default voice. The aula voice ids are now `aula/emma` (en), `aula/dora-pt` (pt-BR) and `aula/dora-es` (es); the old shared aula voice id is gone. A video without a recommended narrator, and a viewer without a kept narrator setting, get the default voice of the language. A video that recommends the retired shared aula voice id is `voice-unknown`; a player ignores a kept setting for it and uses the recommended voice. A voice id never changes its weights: a new model is a new voice, and a retired id is ignored in the player.

### Patch Changes

- 0dc4952: The aula-cloud Worker does not load the whole engine of aula. It loads a small cloud component that has only what the Worker needs: the diff of two snapshots and the origin of aula's host. The Worker upload is about 2.7 MB in place of about 21 MB (0.6 MB in place of 5.9 MB with gzip). The JSON of `aula diff` has the same fields; its keys are now in alphabetical order.
- ae559dd: The aula-cloud web app shows an error that no code handled with the error screen of the player: the message and its causes, the place, the stack, **Reload** and **Copy a bug report**. Before, the page went blank and the error was only in the browser console. The bug report gives the aula-cloud version, the URL of the page and the browser. The player and the web app use the same screen. On a narrow screen, a long URL in the place, the stack or the bug report now goes to the next line.

## 0.43.2

### Patch Changes

- 4ce37ee: Every file of aula's host is a row of one manifest, and the origin of the host is in one place, in the engine. The CLI and aula-cloud get the same files from the same URLs as before.
- cd39a01: A video with music plays in the card of Claude. The media origin of aula-cloud now serves the hosted files (the music stems, the taggers), and the player in the card gets them from the media origin. Claude lets the card connect only to that origin.

## 0.43.1

### Patch Changes

- 3ac68f1: The player lite reads the page of the video as the content of a `<template>`, so the `<base href>` of that page no longer breaks the `base-uri 'self'` CSP of the card in Claude.

## 0.43.0

### Minor Changes

- 3d8e97c: Add `aula build`: it checks, narrates the cloud voice with `--narration` and makes the site in one process, and with `--json-metadata` writes the metadata file of contract 1. A check error writes the errors in the metadata file, writes no site and exits with 0. The narration protocol types and Beff parsers are shared in `aula-cloud-core`, the Worker parses each narration request with them, and the player reads `aula-cloud-voice.json` with its voice, build and cue hashes. The site carries the cloud voice meta, `aula-cloud-voice.json` and the finished cues at `aula-cue/<hash>`.
- b63e984: The web player has a second page, `lite.html` (the player lite): the player of one video of aula-cloud in a sandboxed `blob:` frame that a page of any origin makes. The page is not cross-origin isolated and registers no service worker. It plays only the cues that the build made (`cloud/voice`), keeps its settings in memory and has no list, article or history. Its host makes each `src` and `href` of the page absolute at the folder of the player, with no `<base>`, and adds `<meta name="aula-site">` with the URL of the video that the tool `watch` gives.

  `aula site` copies `lite.html` into each site. aula-cloud keeps it with the other player files, at `/public/player/<player id>/lite.html`.

- 3924e4d: aula-cloud keeps no list of players by aula version. Each build stores the player files that its own `aula site` wrote, and R2 keeps one copy of each file (`blobs/<sha256>`, `players/<player id>.json`). So 100 builds with the same aula share one engine, and an aula version that npm does not have builds too. The card loads the player at `/public/player/<player id>/`.

  The Worker is a mirror of aula's host for the hosted files: it gets a file the first time that it needs it, and checks its SHA-256. A build gets each hosted file that its site names before it passes, so a video plays when aula's host is down. A repository of another language fails before `aula check`.

  With `"cloud"` in `aula.json`, aula loads a hosted file from the same path on the app as on aula's host.

  `@beff/aula-player` is not published to npm any more: the CLI holds the web player.

  An install must be deleted and deployed again: the R2 layout changed.

- adcd43d: The web player has two pages from one code: the player full (`index.html`, the page of a site) and the player lite (`lite.html`, the page of the card of the tool `show`). The player lite has no Narrator row, no dialog of the voices and no "Use recommended" banner, and a cue of a voice other than `cloud/voice` is an error that names the voice. The code that reads the weight file of `aula/aula` is only in the player full.

### Patch Changes

- 5ad4340: The React Compiler now compiles the shared React components of `aula-ui` (the playlist and the top bar of aula-cloud) in the player, the aula-cloud web app and the Storybook, as ADR 35 says.
- 348167d: The card of the MCP tool `show` plays its video in Claude. Claude's CSP has `base-uri 'self'`, which blocked the `<base href>` that the card added to `lite.html`, so the player did not load. The card now makes each `src` and `href` of `lite.html` absolute at the folder of the player and adds only `<meta name="aula-site">`.
- 76328cb: The player validates `aula-cloud-voice.json` with a Beff parser and gives one clear error when the file is not valid. The Worker writes the file from the same shared type.
- ef4aef0: `aula export` now encodes with the x264 `superfast` preset tuned for animation, one thread for each chapter, and the fast AAC coder. The encode uses less CPU, with no visible change to the picture.
- 0dd68b7: The player, the aula-cloud web app, its MCP card, the homepage and the Storybook now use one Tailwind stylesheet, built once and copied as the same file. All styles are Tailwind classes; the hand-written CSS files are gone. The pages look the same.
- 6ced2cf: The site list of `aula site` no longer includes the files of a Phonon voice in a language that it does not speak. aula-cloud mirrors the hosted files of `aula/aula`, the voices in `bundle.voices` of `aula.json` when it lists them, and the stems, so a build does not get every voice file of the catalogue.
- 62deb6a: The player lite (the card of aula-cloud) starts its workers in Chromium: each worker is a classic `blob:` script that imports the worker of the player with `import()`, because Chromium does not start a module worker from a `blob:` URL of an opaque origin. Its splash script no longer throws on the `blob:` URL of its document.
- 832bdc2: The React Compiler and the React lint rules apply to every file of `packages/`, with no list. The web player that the CLI serves is the same.
- e84dcca: The player and the aula-cloud web app now draw the playlist of the videos of a project with one shared component of `aula-ui`. The look, the stills and the strings of the player win. The home page and the project page of the web app use the same series rows and video cards.
- cde7178: The page resolves a relative hosted-file URL of the voice weights against the site root when the page opens, so a move to a video's URL on a site with no `<base>` keeps the file at the site root.

## 0.42.0

### Minor Changes

- e9856cc: aula-cloud has the voice **Cloud** (`cloud/voice`): Cloudflare AI speaks it, with the model and the speaker of the language of the install from one table in the Worker (`@cf/deepgram/aura-2-en` / `pandora` for `en`, `@cf/deepgram/aura-2-es` / `aquila` for `es`, `google/gemini-3.8-flash-tts` / `Kore` for `pt-BR`). The build of a commit has a new step, `narration`, after `aula check`: it makes each cue that R2 does not have, at `cues/<sha256 of the cue key>`, and `list` shows its progress (`building: narration, 12/40 cues`). The player of a narrated site lists Cloud and reads its cues; a play calls no model. A failed call of Cloudflare AI fails the build at `narration`. An `en` or `es` install uses Workers AI and needs no credits; a `pt-BR` install loads AI Gateway credits. `npx aula-cloud wrangler --dev` binds `AI` to a fake model of the Worker, for `wrangler dev`.

  The CLI has the command `aula narrate <url>`, which only the build of aula-cloud runs. `aula site`, `aula web` and `aula export` do not have `cloud/voice`: `aula export --voice cloud/voice` is the error "only aula-cloud speaks cloud/voice".

- c90e84c: `aula export` now writes the captions as a subtitle track in the MP4 by default and keeps the picture clean. The viewer's player turns the captions on or off; the track is on by default, in the language of the video. `--captions picture` draws the captions in the picture, `--captions srt` writes an SRT file next to the MP4, and `--captions off` writes no captions.

### Patch Changes

- cf33b30: The site list, the view titles and the slides text now live in the player package. No behavior changes.

## 0.41.0

### Minor Changes

- e33494b: `aula diff <base.json> <head.json>` (or `aula diff <head.json>` with no base) compares two snapshots made by `aula check --snapshot` and prints one JSON object: each video's `state`, `head` and `whole`, each chapter's `state`, and the line diff of the timeline items of each changed chapter. It reads only the snapshots: no repository, no `aula.json` and no source file. Chapters whose items are equal have a `null` timeline.

## 0.40.0

## 0.39.0

### Minor Changes

- 06a8795: `aula check --snapshot <file>` writes a JSON snapshot of the checked videos and their chapters: each video's `id`, `title`, `head` hash and chapters, and each chapter's `id`, `heading`, `fingerprint` and timeline `items`. The head hash covers the video's manifest data (title, description, narrator and music), title card scene and thumbnail scene; the fingerprint covers the chapter's scene, narration script and the bytes of the pictures and clips it shows. A draft video is not in the snapshot, and a check with an error writes no snapshot.
- ab40102: `aula check` warns `repository-layout` and `repository-import` when a repository is not in the suggested layout. A video module is `<id>/index.ts`, its chapters are directly in its folder, other code is in a video folder or `shared/`, videos import only their own folder, `shared/` and packages, and `shared/` and the theme import only `shared/` and packages. A repository of one video with no folders gets no warning. The warnings do not change the exit code unless `aula.json` has `"warningsAreErrors": true`. The reference and the `aula-video` skill describe the layout.

## 0.38.0

### Minor Changes

- 42b7496: aula-cloud has pages for the **Builds** and the **Deployments** of every repository, with tabs on
  the front page and on each repository page. A build shows its state, the step that failed, its
  errors, its videos and its deployment; a deployment shows the commit that became `main`, who
  published it, how and when, its published links and its build. The Builds pages need a writer;
  the Deployments pages are open to a reader. The records of the builds and the deployments are in
  two new D1 tables: this release needs a new install (ADR 27).

  Every page of aula-cloud and every video page has one top bar: the name of the app, the
  breadcrumbs and the signed-in user. The web app and the player draw the same `TopBar` from the new
  private package `aula-ui`. A host marks its pages with `<meta name="aula-host">` and answers the
  description of the bar; the player downloads it once and adds the title of the video as the last
  breadcrumb. A page without the element has no bar, and a framed player has none either. The
  breadcrumbs of a video page go back to the repository, the branch, the build and its deployment,
  and a reader sees only the pages that a reader can open.

## 0.37.1

## 0.37.0

## 0.36.3

## 0.36.2

## 0.36.1

## 0.36.0

### Minor Changes

- 7527f7e: `aula.json` takes an optional `cloud` field, the URL of an aula-cloud install: `"cloud": "https://videos.example.com"`. With it, the CLI downloads the hosted files (the voice weights, the taggers) from `<cloud>/<sha256>/<name>`, not from `aula.lucasavila.com`, with the same SHA-256 check and cache, and the pages of `aula site` load them from there. The aula-cloud Worker serves the hosted files of R2 at `/<sha256>/<name>` on the app's origin (404 when R2 does not have one), and its build Container gets them from the app too. `hosted` of `aula-player.json` lists every hosted file of each language (aula-voice, the tagger, the voices and the music stems), so `aula-cloud deploy` copies all of them into R2, in one bulk put. The `remote` tool tells Claude to set `cloud` in `aula.json`. So behind a firewall, only the domain of the install must be allowed.
- 893bc21: A site and a video bundle have no `index.md` file. The article view makes the Markdown of a video in the browser, from the running video: the MD segment of the view switch opens `<video>/article/#markdown`. No page has a `text/markdown` link, and `llms.txt` links the article page of each video.
- 27782bf: The player owns all its UI text. The `index.html` of the player has only three slots: `{{aula:lang}}`, `{{aula:title}}` and `{{aula:data}}`. It has the splash text of each language, and shows the text of the page's `lang` with CSS, also with JavaScript off. `player-page` and `site-files` of the engine take no splash strings and no view labels. A host writes the title of the video in `<title>` and `og:title`; the player adds the label of the view when it starts.
- 28b6e6d: Breaking: the folder with an `aula.json` is a repository. `VideoInputs.rootTheme` is now `repositoryTheme`, and each `aula` command takes `--repository <folder>` in place of `--root <folder>`. The documentation of the method, the help text of the CLI and the text of aula-cloud use the word "repository".

### Patch Changes

- ae191da: `aula check`, `aula preview` and `aula export` take the rest of their flow rules from the engine: the check-run's thumbnail rule and result, the JSON of an error, the thumbnail path, the order and stop rule of a preview, the scene files, stop rules and clip ffmpeg arguments of an export, and the narration progress line. The output is the same.
- 587d99a: Live edits in `aula web` no longer stop the app when it asks the narrator for a cue that it spoke before. The narrator now copies the word-time arrays of a kept speech as well as its samples, so transferring a speech to the page does not detach the copy that the worker keeps.
- 285817c: The engine now owns the remaining rules of the repository load and of the CLI arguments: the plan of a repository, the theme error of its bundle, the lazy part findings, the package paths and file names of the Node host, the source line of a diagnostic, the language rules of `aula tokens`, the version check and the command plan. The CLI uses one host and one `run-videos` call for each repository load. The output is the same.
- 89c780e: Short command output: each finding prints on one line with its place and code, each fix once below the first finding that has it, and a note is a finding with the severity `note`. A clean video prints no line in a repository check, and a clean pass is one line. A video prints at most 5 lines of each code, then one line that names `--json` for the rest. Progress prints as one line that replaces itself only when stderr is a terminal. The pool, download, done and summary lines are gone. `preview` prints one line per chapter folder, `export` prints one result line with the duration and music, a video of one chapter prints no `Pace of the video` line, and a run that is not clean ends with one `next:` line.
- 0243eab: The engine now owns the remaining rules and text of sites, `aula web`, install results and voice downloads: it takes the raw videos of a site, builds its listing and pages, counts its copied files, compares video lists after a change, maps URL paths and the listen host, gives the lines and errors of a real install, and gives the union of a voice's files and the download failure text. The output is the same.
- f8a27b2: The web apps of aula are styled with Tailwind CSS classes: the aula-cloud web app, the player and the homepage and docs pages. They share one Tailwind setup and the page tokens of aula-engine, and keep only a small base layer of theme values and resets. The pages look the same.

## 0.35.0

### Minor Changes

- 60b0244: New package `@beff/aula-player`: the web player of each version of aula, as a page template with no video in it, and `aula-player.json` (`{ "format": 1, "aula": "<version>" }`). New package `@beff/aula-cloud`: `npx @beff/aula-cloud init <folder>` writes a Cloudflare Wrangler project whose `package.json` lists every released player. Test it locally with `npm install` and `npm run dev`, then deploy it with `npm run deploy`. `aula site` and `aula web` write each page with the same function as a host of players.
- 1c98057: Remove the `text-brief` rule. It measured each value of a number that counts as a new text, so a counter could never pass. `layout-brief` still finds a text that leaves in the move that shows it, and now quotes the last value of a number that counts. The timed moves of a chapter have no `texts` any more, and `TimedText` is gone.
- 1939c8a: Each video of a site is a bundle folder that plays from any URL. `aula site` and `aula web` write `site-<build>.json` (the list of the videos) and, for each video, `<video>/aula-bundle.json` (the manifest, with the SHA-256 of each file), `<video>/code/` and `<video>/media/`. The repository-wide `bundle-<build>.json`, `code/` and `media/` are gone. The player reads the manifest and refuses another format or another version of aula.

### Patch Changes

- 692d53c: A video bundle has the same bytes at every URL. Its code imports the packages of the player from a module of its own bundle, never from a path of the site, so the site list can give a bundle folder at any path or on another host. A source map is served as `application/json`.
- 4c90a13: `aula check`, `aula timeline`, `aula preview`, `aula export` and `aula tokens --video` load the repository from its bundle, as `aula site` and `aula web` do. The bundle is built one time for each command, and diagnostics name the source files and lines through its source map. A theme package is resolved by the bundler; a missing theme is a `bad-entry` diagnostic of `aula.json`. The module loader of Node and its hooks are gone.
- 4ff4431: The engine owns the tagger files and the music library: the catalog gives the tagger files, the stems of each track, the default voice and the mix, and the music calls take a track id and a seed. TypeScript keeps no copies of these files or values. The output is the same.
- c31d8e6: `aula check` checks the recommended narrator of each video against the catalog and the language of the repository: a recommendation is `voice-unknown` or `voice-language` at the `AulaVideo` call when it is not a voice or does not speak the language. `aula check` reports both with no voice loaded, and a voice given with `--voice` is still checked at load. The cue task that times the sound of a cue is named `soundTime`; only the narrators use it, and `aula check` times with the predicted clock.
- cff16d2: `aula check` takes the lines, the counts, the progress lines and the exit sense of a check from the engine's `check-run` resource. `aula export` checks its video with the same resource. The output of `aula check`, with and without `--json`, and of `aula export` is the same. `aula site` and `aula web` list the videos with the engine's `run-videos`.
- 54c9a26: The engine build takes its constants from a native Rust binary of the engine crate, so a fresh `pnpm install` builds the engine. The engine component no longer exports `constants`.
- eae8d30: `@beff/aula` owns the module global of the open run and no longer exports it. Other packages get the engine from the capability bag: async code calls `await getEngineMemoized(capabilities)`, and sync code calls `getEngine(capabilities)`. `getEngine(capabilities)` fails before the entry awaits the load, with a hint to await `getEngineMemoized`. The public engine accessor export of `@beff/aula` is removed. The text functions of `aula-engine` take the capability bag first, and `nodeEngine()` gives a bag with the engine loaded.
- 259366a: `@beff/aula` exports the music and tagger types of the narration catalog (`BedDucks`, `BedMix`, `LanguageFiles`, `MusicInstrument`, `MusicTrack` and `PageMusic`). The engine build writes its generated constants and sampler exports before any module imports them, so a clean build completes.
- b15bde6: `aula web` waits for a build in flight when it stops, and the web player's pool worker opens its run before it serves tasks, so the page loads its videos and the splash ends.
- fa7a616: The web player's pool worker fails a task of an unknown module before it waits for its run to open, so a task posted as the worker starts gets its answer.
- 96274c1: Keep `aula web` serving a video bundle while a chapter does not load: its manifest no longer fails when the chapter has no Markdown text.
- 4eed66f: Every video reserves the notice band at the bottom of the frame, with or without a notice (ADR 22). The layout of a video no longer depends on its notice or its voice: `toEdge(m.DOWN)` and `toCorner` always stop above the band, and `notice-overlap` checks every video. A video with no notice draws nothing in the band, which stays the background of the theme. `noticeBand` is gone from `@beff/aula`, `stage.noticeBand` is always a rect, and the engine's generated `NOTICE_BAND` constant gives the band's share. The WIT drops `set-notice-band` and the `notice-band` field of the export options, and the renderer takes no notice band.
- 66e2c73: `aula preview`, `aula export` and `aula install --dry-run` take their planning rules and text from the engine: the preview jobs and end lines, the caption pictures of an export, the `--captions` default and output `.mp4` check, and the lines of a dry run. The output is the same. The engine also gives the out-of-date notice only for the commands that print it.
- dd60f33: `aula check` notes for a word that has a reading for one reader but none for the other now name the missing reading: `phonemes` when a word has no phonemes (a voice that reads phonemes says its `say`) or `text` when a word has no `say` (a voice that reads text says it as written). The note kind is `reader`. The engine names the readers of a word `phonemes` and `text`: `@beff/aula` exports the `Readers` type in place of `Providers`. The narration catalog gives the sentence limit as `sentenceWords` in place of `chunkWords`.
- 2466f21: A rule can give options for each narration language with `Rule.languages`: the language of the repository's `aula.json` selects them. The `fast-chapter` rule of the method uses 165 words a minute and `long-paragraph` uses 40 words for pt-BR and es, so a pt-BR or es repository needs no copy of these limits in its `theme.ts`. An option given in the rules of the theme wins in every language.
- 00483b5: The engine writes the site bundle and `llms.txt` and lists the files of an earlier site to remove. `aula site` writes the same files with the same bytes, and its summary line and `--base` check are the engine's.
- 26f6770: The notice of a voice is decided in one place: the catalog of the engine. `voice.notice` gives the notice of a voice when its licence needs one, and `run-notice(voice, video)` gives the notice of the voice, the notice of the video, or both (with the voice notice first). `renderChapter` takes the required `voice` option and draws its notice in the fixed notice band; `aula check` draws only the notice of the video.

  `resolveVideos` no longer takes a voice or a notice: `theme.narration.narrator` is only a recommendation and `theme.picture.notice` is only what the author wrote. The build resolves the voice with `effectiveVoice`, the export uses `run-voice`, and the player draws the chapters again for a new voice without resolving the entry again. `withVoiceNotice`, `VOICE_NOTICE`, `nonCommercial`, `recommendedVoice`, `LazyVideo.recommended` and `--notice` are removed. `picture.notice: false` removes only the notice of the video; the notice of a non-commercial voice still shows. The MP4 tags and log line use `run-notice` and `voice.notice`.

## 0.34.0

### Minor Changes

- dfd2376: `aula install --dry-run` prints each step that `aula install` would do (`would run …`, `would link …`) and changes nothing. It gives the same errors and the same exit code as a real run. A real run now prints each change as `done: <change>`, and a package manager that fails is `cannot run <command>: it stopped with exit code <N>`.
- f62c65f: New command `aula install`. Run `npx -y @beff/aula-cli@latest install` to install or update aula. It adds `@beff/aula`, `@beff/aula-cli` and `@beff/aula-method` at the exact version of the command, and `typescript` and `@types/node`, with the package manager of the lockfile (npm when there is none). It writes a `tsconfig.json` when there is none. It links the skills of `@beff/aula-method` into `.claude/skills/` and `.agents/skills/`. A failed step (for example, no permission to write `.claude/`) does not stop the other steps: it is an `install-failed` error that tells what to do next.

  The out-of-date line and the `version-mismatch` hint now name this command. The docs no longer tell you to install the skills from GitHub or to link them by hand.

- a7575d4: `index.ts` is no longer special (#1588): a repository is a folder whose `aula.json` names its entry module. A folder with no `aula.json` stops each command with `error[no-aula-json]`, and its hint gives the file to create. The error `not-index` is gone: a wrong default export is `not-entry`. The bundle of `aula web` and `aula site` resolves `./foo` only to `./foo` or `./foo.ts`, as Node does, not to `./foo/index.ts`.
- f5c3c08: `aula.json` takes its `theme` from a package (#1444): a `theme` value that does not start with `./` or `../` is a package specifier, resolved like an import from the folder of `aula.json` (the `exports` field included), as `{ "entry": "./index.ts", "theme": "my-kit/theme" }`, where the kit exposes its theme as the default export of that subpath. Several repositories can then share one kit's theme with no forwarding `theme.ts` in each. A value that starts with `./` or `../` stays a relative path, and `entry` stays a relative path. The bundle of `aula web`/`aula site` imports the same specifier from the declared repository, so both paths load the same module. A specifier that does not resolve, or whose default export is not a theme part, is a `bad-entry` error naming the specifier.
- abb0c7e: `aula site --copy-assets` bundles only the voices that `aula.json` names (#1560). The new `bundle.voices` field of `aula.json` is `"all"` or a list of voice ids. A copied site has the aula voice, the voices of `bundle.voices`, and the music stems that its videos use, and no other stem. A voice that a video uses or recommends and that `bundle.voices` does not have stops the build: `video "intro" recommends "phonon/hugh", but --copy-assets bundles only the voices in bundle.voices of aula.json, and "phonon/hugh" is not there`. An unknown id is an error that lists the known ids. The dialog of the voices of a copied site lists only the bundled voices. `bundle` has no effect without `--copy-assets`.
- ce2c3b7: A command names a chapter by its number, as the chapter list of the page shows it: `aula check 2`, `aula preview <out> 2:40`, `aula timeline 0` (0 is the title card). The command loads only the modules of the chapters that it names, so a half-written chapter does not stop the check of another one. A chapter module that throws when it loads, or that has no `AulaChapter` as its default export, is now an error of that chapter only, with its number (`video <id>, chapter 2: …`). Every message names a chapter by that number (0 is the title card), so it can be copied into a command: `aula check` reports it and checks the other chapters and the other videos, and `aula web` shows the other videos. `resolveChapters` takes the numbers of the chapters to load.
- f22d6e2: No `aula` command takes a folder argument (#1589). The repository is the current folder: run `aula check`, `aula web` and the others in the folder of `aula.json`, and `--repository <folder>` reads the `aula.json` of another folder. A command reads that one folder only: there is no search of the parent folders, and the `not-repository` error is gone. `aula tokens --video <id>` reads the texts with the lexicon of that video. The method's skill and rules show the commands with no folder.
- 4c6492e: `aula export` draws the captions in the picture by default, the same way the player draws them. The engine lays out each caption block once: the blocks end at the end of a sentence ("e.g." does not end one, "…" does), and the lines are measured in the house font. The player, the transcript, the export, the SRT file and the subtitle track all get the same blocks and lines. In the player, the size setting scales the caption and no longer breaks its lines again. `--captions` picks the output: `picture` (the default), `track` (a clean picture and a soft subtitle track), `srt` (a clean picture and an SRT file next to the MP4, with its name) or `off` (no captions). The `--srt` option is gone: use `--captions srt`.

  The engine has one clock and one timeline of the video: the pace of each cue, its waits, the start of each chapter, its clips and its captions. The player, the export, the transcript and the SRT file read the same times, so the picture, the sound and the captions agree at every frame, and a pause of the same length gives the same samples between two cues and between two sentences. `ChapterRun` has the chapter's `timeline` (`DrawnTimeline`) in place of `frames`, `chapterSeconds`, `waits`, `embeds`, `moves` and `narration`; the types `NarrationWait` and `PlayedEmbed` are gone.

- 39d1ff3: Chapters are lazy parts, as the thumbnail is: write `chapters: [() => import("./first-chapter.ts")]`. The entry of a site then holds only the titles, the themes and the thunks. The page imports it and calls `video.thumbnail()` to draw a card, and loads the chapter files of a video only when it plays that video. `aula check` of whole videos, `aula site` and `aula web` fail with `chapter-static-import` when an `import` statement brings a chapter module into the entry or into a thumbnail module.

  The page lists the videos from the site bundle that `aula site` and `aula web` write, and loads no chapter to list them. `aula site` and `aula web` draw no thumbnail: `aula check` draws each one and finds a thumbnail that throws.

- 9cad4f1: New `AulaLibrary({ id, title, description, series })`: the root of a site that holds series. Its root is a landing page with one row of cards for each series, and each series has a page at `<site>/<series>/`. A series holds only videos, and gets a `description`. The player shows the series of its video and has a link "All videos" back to the root. Nested series and their sections are removed. `AulaVideo` has a required `thumbnail: (theme) => m.Mobject`: the picture of the video in the lists, drawn in the page (`thumbnail-missing`, `thumbnail-invalid`); `aula preview <out> thumbnail` writes it. The pages have no `og:image`.
- e38599c: MathJax loads at the first `m.MathTex` or `m.Tex` in Node, not before (#1616). A kit's test file with no formula no longer loads it: its setup module `@beff/aula/vitest` takes about 70 ms less for each file. The `aula` command also loads MathJax only for a video with a formula. The constructors stay sync.
- 5847e18: `theme.music.track` is required for a video with music (#1629): there is no default track, and a video with music and no track is the error `track-missing`. The tracks are `"major-107"`, `"major-125"` and `"minor-94"`. `"major-107"` is aula's original music (D major, D A Bm G, 107 BPM), the only music of aula 0.33.0 and older; `"major-125"` and `"minor-94"` are new in this release. When you upgrade, set the track that your videos should keep in the repository's theme: `m.mergeTheme(method(), { music: { track: "major-107" } })` keeps the music of aula 0.33.0.
- 451a700: The music has two new tracks, each with its own key, tempo and chords (#1379): `"major-125"` (F major, 125 BPM) and `"minor-94"` (E minor, 93.75 BPM). The theme picks the track with a new group, `theme.music.track`: a kit, a series or a video sets it in its theme part (`theme: { music: { track: "minor-94" } }`). The seed of `AulaVideo({ music: { seed } })` still picks the takes, now in the track. A track that aula does not have is the error `track-unknown`. The track is fixed when the video is built; the player has no setting for it. `pickBed(track, seed)` and `bedName(track, files)` take the track, and the name of a bed starts with it (`major-125: pulse-2 piano-0 …`), so `music-same-bed` compares beds of one track only.
- 474f50d: No default parameters outside the Manim CE API (#1469): `bundleWorkspace`'s `entry` parameter no longer defaults to `INDEX` (`"index.ts"`); pass it explicitly.
- 474f50d: No default parameters outside the Manim CE API (#1469): the exported functions of this package that had a default now require that argument explicitly — `aulaVoiceUrl`'s `release`, `loadMusicBed`'s `mix`, the `lexicon` of `britishPhonemizer`/`portuguesePhonemizer`/`spanishPhonemizer`/`textTokens`, `inScriptOrder`'s `reading`, the `maxLength` of `splitPhonemes`/`batchesFromPhonemes`/`batchesOf`, and `narratorOf`'s phonemizer. Pass the former default explicitly.
- 474f50d: No default parameters outside the Manim CE API (#1469): the exported functions of this package that had a default now require that argument explicitly — `clock`/`clockPredicted`'s `only` and `names`, `host`'s and `loadVideo`'s/`loadIndex`'s `only`/`glue`, `videoMarkdown`'s `notice`, `wordNotes`' `unclear`, `pictureStills`'/`stillsOf`'s `embeds`, `readyParts`' `none`, the `chars` of `wrapSlideText`/`slideTextScene`, and the label arguments of `viewLabel`/`viewTitle`/`titleOf`/`nextOf`. Pass the former default explicitly.
- 3c42e96: The Phonon 40M pt model (#1438): `phononModel` takes the language of the runtime (`pt` or `en`), and each model's voices share that model.
- 34228e3: aula now requires Node 26. In Node 24 (V8 13.6), a worker thread of the pool that tiers up a WebAssembly import wrapper could free a wrapper that the code GC had already freed, and the process died with SIGTRAP (`Check failed: jit_page_->allocations_.erase(addr) == 1`). The V8 14.6 of Node 26 has a new wrapper cache without this defect. When `node --version` is older, put Node 26 first on `PATH`: `export PATH="$(dirname "$(npx -y node@26 -p process.execPath)"):$PATH"`.
- 309d7be: The player tells the viewer when the voice is too slow on this device (#1394): at a hold for the speech of a chapter, after 20 s or more of play with no break, when the workers measured that the voice makes speech slower than playback uses it and that aula-voice would have had the chapter ready, the banner above the picture says "<name> is too slow on this device. aula-voice plays without pauses.", with "Use aula-voice" and "Keep <name>". It shows one time for each voice in a page load, and never for another cause of a hold.
- 421b677: Spanish is the language `"es"` (#1590): the `language` of `aula.json`, `NarrationLanguage` and `aula tokens --language es`. `"es-419"` is no longer a language of aula. The voice gives the accent, as in English.
- 2812f84: The thumbnail of a video is a module of its own: `AulaVideo({ thumbnail: () => import("./thumbnail.ts") })`, and the module exports `AulaThumbnail((theme) => mobject)`. The bundle of a site is split at each `import()` into files in `code/`.
- 365f19d: The aula command says when aula is out of date. `check`, `timeline`, `preview`, `export`, `site` and `web` print one line on stderr while a newer `@beff/aula-cli` is on npm: `aula 0.33.0 is out of date: 0.35.0 is the latest. Update the three aula packages and read their changelogs.` The command asks the npm registry at most once a day, with no wait, and keeps the answer in `node_modules/.cache/aula/update.json`. The aula-video skill and the new "Update aula" section of METHOD.md tell the agent how to update.
- e6fa20b: When `@beff/aula`, `@beff/aula-cli` and `@beff/aula-method` have different versions, each `aula` command stops with `version-mismatch`. The error gives the three versions and a `pnpm add` hint. `--help` and `--version` still print.
- 3313402: The narration languages and the voices are one registry in Rust, which the engine gives as its catalog (`site.catalog()`, `site.voiceFiles`, `site.runVoice`). TypeScript has no table of its own: `NARRATORS`, `VOICES`, `NARRATION_LANGUAGES`, `speaks` and `CHUNK_WORDS` are gone. `Voice` is the record of a voice in the catalog (id, name, gender, locale, license, files), and a narrator is its id, a `string`. Read a voice with `catalogVoice(catalog, id)` and a language with `catalogLanguage(catalog, language)`. The `NarrationLanguage` of the code is `"en" | "pt-br" | "es"`; `aula.json` keeps `"en"`, `"pt-BR"` and `"es"`. A wrong `language` in `aula.json` is now `(language) expected one of "en", "pt-BR", "es", received: "fr"`. The site page reads the catalog from the site bundle, and its data names the aula-voice weight file and the voices of the site in its language.
- 2d87815: `warningsAreErrors` is a field of `aula.json`, not of the video code (#1652). `"warningsAreErrors": true` makes `aula check`, `aula export` and `aula site` report each warning of every video of the repository as an error. The default is false. `AulaVideo` and `AulaSeries` do not take the field. To migrate, remove `warningsAreErrors` from `AulaVideo` and `AulaSeries`, and add `"warningsAreErrors": true` to the `aula.json` of the repository.
- f8993e7: The `ui-catalog/` i18n library (#1459): one string catalog per language of the web app (the English catalog defines the key set, each other catalog is typed against it), the one `uiStrings(language)` resolver (exact → base subtag → English, a missing key or plural form falling back to the English text), and `fill`/`plural` ( `{param}` templates and `Intl.PluralRules` of the resolved locale). Pure data in, strings out: the browser app and the Node-side page generation resolve the same catalogs the same way. To add a language: one catalog module and one registry entry.

### Patch Changes

- e76afcf: The voice files, the Phonon files and the music stems now come from `aula.lucasavila.com` (Cloudflare R2 behind the Cloudflare CDN) instead of GitHub Pages. The files are the same, with the same sizes and SHA-256 pins, so nothing else changes for a video or a site.
- 0e70873: `aula tokens` with no folder needs `--language en`, `pt-BR` or `es`: no language is the default. The options of every usage line are in one order, and the help of `export` and `check` and the package description are fixed.
- a8e0779: `aula.json` is read and checked by the engine: its five fields, the language tag and the voice ids of `bundle.voices` are checked in Rust, with the same `bad-aula-json` and `bad-entry` messages. TypeScript keeps the file read, the resolution of a theme package and the paths.
- 923a996: The pages of `aula web` and `aula site` show aula's mark, "Play a" (#1532): a lowercase "a" whose bowl has a play triangle cut out. The control bar's aula link is the mark alone, at the size of the other icons, in place of the word "aula" and its "?" icon; its name is "aula", and it still opens the aula homepage. The loading splash shows the mark before the word "aula", and the pages have the mark as their favicon. The Info dialog is still in the settings menu and in the player's context menu.
- 421b677: The Spanish aula-voice is now the release v0.0.2-es-419 (#1418). It is the same student, trained on Kokoro `ef_dora` (28.36 h), at step 90,000 in place of step 10,000. Its weight file is `61bb1e4d…`. Its pitch error is 0.58 semitones (0.78 before). The new model speaks a little slower, so the Spanish estimate now speaks 15.6 characters a second (16.0 before), measured with the new narrator's clock on the paragraphs of `fixtures/language-es`.
- 3486a71: The method and the help of `aula web` and `aula export` name both ways to watch: the address of `aula web` on the person's computer, or the MP4 of `aula export` in Claude chat or a cloud session.
- 5503307: The build worker of the page makes its capabilities one time, in the entry of the worker. The build reads the page's files and the bundle's modules through the worker's capabilities. The page looks and works the same.
- eadcbe4: Brazilian Portuguese and Spanish captions break a block of two lines at the best grammatical boundary, with the rule of the English captions and the tags of the tagger of each language. A line does not end after an article, a preposition or its contraction (`do`, `del`), a conjunction, a relative (`que`, `donde`), a pronoun, a negation or an auxiliary (`é`, `puede`), and does not split a noun from the adjective after it (`triângulo retângulo`, `lado opuesto`), a verb from its infinitive, participle or gerund (`pode crescer`, `fue dibujado`), or a first name from a last name. A line starts before a finite verb, not before an infinitive, a participle or a gerund. The tagger of the language loads at the first captions of a pt-BR or es video: in `aula check`, `aula export` and the player's build worker.
- aa62083: The captions have the look of the old player again: the medium size is 18 pixels on a picture 860 pixels high (about 2 % of its height), with the box, the padding and the radius in the same pixels, and the text is always at the normal weight. The player and `aula export` draw the same captions.
- 70419f6: The engine joins and counts the findings of a check, and writes the last diagnostics that TypeScript wrote: `cue-no-spoken`, `show-open-move`, `asset-kind`, `asset-missing`, `chapter-static-import` and the status lines of `aula export`. `aula export` checks the video once, with each open move an error, so its count line counts the open moves as errors. `aula web` prints a failed request as a diagnostic, as the other commands print an error.
- a9482ef: With `--json`, `aula check` and `aula timeline` print one JSON object for every outcome. An error that stops the command, such as a video module that throws, is a finding of that object, with the same code, message and place as the text output. In a series, a video whose check fails and the findings of the series are JSON objects too.
- 3eb8439: `aula check` makes each value one time per run: one project lexicon for the text, order and render passes; one text pass for each chapter; the voice of the repository's language starts on one worker before the videos load, and the predicted cues run there; the cue times are kept in the `cues/` folder of the asset cache, for an install and for a checkout; a file at its place in the asset cache is not hashed again.
- 79d052b: The checks, the clock and the export read the engine from the run's bag, and the tests build the worker pool from fake threads the same way the CLI does.
- d2071a1: Ship the license notices of the third-party code in the CLI: Skia PathOps, MathJax, mhchemParser and the `@jridgewell` packages in `dist/licenses/`. `aula site` writes `third-party-licenses.md` into each site, with the licenses of the packages that the page inlines, and `third-party-licenses/` with the notices of the engine wasm (Skia PathOps, eSpeak NG, the fonts), the G2P data and the Phonon runtime.
- bdb86b6: The CLI makes its capabilities one time. The worker pool, the bundler and the source maps are made from them on first use and close when the command ends. In a series, `aula check` prints the lines of each video when its check ends, from the lines that the check returns.
- 6c8c866: Remove dead code: no behaviour changes.
- add2fce: The engine reads stacks and makes the diagnostic of a thrown error, with one `caused by:` line for each cause. It also probes pictures and clips and builds the model and the texts of `aula check` and `aula timeline`. `endsSentence` of `@beff/aula` gives the engine's rule for the end of a sentence to the rules of a kit. A heading or a title that ends with `…` or `."` no longer gets an extra period. A worker that crashes reports the engine's diagnostic of its error, with its place, to the page's error screen.
- 5376c72: The downloads of the asset cache no longer fail with `ETIMEDOUT` while `aula check` (also the check of `aula site`) keeps the process busy: the CLI connects to one address of the host, in the order of the system's resolver, instead of Node's 250 ms try of each address, whose timer fired after a busy stretch of the event loop even when the connection was made.
- c53c1ae: `--include-drafts` help: `aula site` only hides a draft. Remove its import to leave a video out of a site.
- 5f38abf: Each entry (the CLI, a worker of its pool, the page, a Vitest setup) makes the engine one time, on its first use, and passes it in. The engine keeps no state of its own. `@beff/aula` exports no engine and no setter of it. `@beff/aula/vitest` gives the engine to a kit's tests.
- 18bda8e: Spanish has a part-of-speech tagger: spaCy's `es_core_news_sm` 3.8.0 (GPL-3.0), in the Rust tagger of the engine, on the same path as the pt-BR tagger. The engine loads it when it first needs Spanish tags, in the CLI and in the browser workers, from the asset cache of each. The asset host serves its weights with their license files, and `aula site --copy-assets` copies them for an es video. No package has them. A failed download stops the work.
- 9c1f201: Each tagger loads the first time the captions of its language need tags, and never before: a repository loads only the tagger of its `aula.json` language. An en or pt-BR page has no URL of the Spanish tagger, `aula web` does not serve its files there, and `aula site --copy-assets` does not copy them.
- 81fcf5a: The eSpeak NG notice in `dist/licenses/` names where to get its GPL-3.0 Corresponding Source: the build files in `crates/aula-voice-g2p/espeak/` of https://github.com/lucasavila00/aula and eSpeak NG tag 1.52.0 (commit 4870adfa25b1a32b4361592f1be8a40337c58d6c).
- 77ee235: The engine reads and writes its kept cue times and the update cache through a small synchronous `files` import. The files in `cues/` and `update.json` keep the same format, the update notice keeps the same text, and the checks of a kept cue and of the update cache run in the engine. The cue build hash is now computed by the engine.
- 834538b: The packages build and pass their checks again after the recent merges. `Chapter.starts` is
  production state again, the optional engine file system keeps the capability analyzer quiet, and
  the changed files are formatted. No API or behavior changes.
- 0db0c4d: Fix the narration tests and the voice timing alias after the kept timing types moved into the engine.
- 0bf1382: Export `Either` from `@beff/aula` for the public `Assets` type, and fix the static checks, formatting and tests after the recent merges.
- a4cd9a0: The G2P data and the taggers are capabilities: `getG2p` gives the engine with the G2P data, and `getTagger(language)` the engine with the tagger of the language. `nodeEngine()` of `@beff/aula/node` gives both, so `await using run = await videoRun(await nodeEngine())` does not change. A bag of your own that reads text takes them from `nodeEngine()`. A file loads at its first use, as before.
- 95d81d3: The TypeScript constants of the engine and the sampler's TypeScript interface are generated at build time from the engine and its WebAssembly module. Nothing changes for a video.
- 3bde584: Hosted file downloads return an `Either` whose `Left` names what failed, the file and process effects of `aula install` and the repository read return `Either` values, and the error a failed download or effect shows is unchanged.
- a518a0a: The plan of `aula install` is in the engine: the package manager of the lockfiles, the `tsconfig.json` of a new folder and the links of the skills are read and planned in Rust, through the engine's `files` import. The steps, their texts and the errors stay the same. A file or a folder at the path of a link is still refused and never removed.
- 8b29a03: The engine glue comes from `@bytecodealliance/jco-transpile` 0.26, which tests for JSPI once instead of in each export. The load no longer needs a `WebAssembly.promising` shim, and it is fast in browsers and Node versions without JSPI.
- 96646e5: The lazy scope of each entry is in its bag as `lazies`: `nodeEngine()` of `@beff/aula/node` gives it too.
- eb23bf7: A chapter that fails stops only itself (#1535). `aula check <folder> <chapter>` (and `timeline`, `preview`) reads and runs only the named chapters: the `timeline` of another chapter is not called, and the `other chapters:` line and the `others` field of `check --json` are gone. The diagnostic of an error that a chapter's code throws starts with `video <id>, chapter <id>: ` (the title card is chapter `title`). In `aula web`, a video with chapters that fail to read shows the diagnostics of every one of them. `aula site` and `aula export` run `aula check` first: an error (with `warningsAreErrors`, a warning too) means no output and exit 1. When a chapter of any video fails, `aula site` writes no site and prints every diagnostic. An import error of a module is Node's own error, as it is: the `stopped by an error in <chapter>` guess is gone.
- b97c992: A chapter or thumbnail module that does not build (a syntax error, an import of a file outside the repository) is an error of that part only: `aula check`, `aula web` and `aula site` report it at its chapter (`video <id>, chapter <n>: …`), and still bundle and check the other chapters and videos of the repository.
- 9f02b22: `aula web` reads aula-voice's weight file one time and keeps it for the run of the server. A failed read stays failed until you start the server again.
- 227e448: The engine's pronunciation lexicon keeps only words that are not names or of one subject. The names of tools, products and organizations move out, and the example kit gives `FINMA` and `esbuild` with the same readings in its theme lexicon (#1803).
- 7275bce: The landing page, the series page and the player's side column match the library design: the round corners of the cards, the rows and the series box, 44 px play buttons, the dark lines between the thumbnails of a series, the line heights of the counts, and, in the wide layout, the series box open on the current video from the start.
- 6531ead: The lint rules `aula/no-own-error-check` and `aula/keep-cause` are on, and `aula/no-catch` allows one function of a file and reports disable comments. A new error in a catch clause or rejection handler keeps its cause. Behavior is unchanged.
- 941f774: The engine writes all of aula's Markdown with one writer and one escape rule: the `index.md` of a video and the `llms.txt` of `aula site` and `aula web` (unchanged), and the script Markdown, whose title, headings, paragraphs and embed lines now escape their Markdown marks.
- 8e31550: The web player loads MathJax after the engine again, so it does not take the bandwidth of the engine download.
- a68878c: The functions of the capability bag that keep their value in `runStorage` are named `get<Name>Memoized`: `getEngineMemoized`, `getEngineModulesMemoized`, `getG2pMemoized`, `getTaggerMemoized` and `getSamplerMemoized`.
- 8a7549d: `@beff/aula-method` ships the reference of aula in `reference/`: `chapters.md`, `api.md`, `kits.md`, `cli.md`, `narration.md` and `site.md`. `METHOD.md`, `RULES.md`, `REVIEW.md` and the READMEs of the three packages link to these files, not to GitHub, so an agent reads the docs of the installed version.
- dec21e2: The stub of `@beff/aula-method` that `aula site`, `aula web` and `aula timeline` load has `textBrief`, as the package exports it.
- 257f206: The page's license notices stay under the name of their component, even when a dependency ships a text with the same bytes.
- 9187ed4: The narrator of each voice and the files of a voice, a Phonon model and the music stems are read through the entry's capabilities (`assets.hosted`, `phonon`, `http`, `narrator`) and kept for the run in `runStorage`. A download prints `Downloading <file>`. A cue that fails no longer stops the other cues of its video; the video still fails.
- acefb39: The Narrator dialog of the player shows the id of each voice after its name (`phonon/maeve`), the value that `theme.narration.narrator` takes. METHOD.md (The look) tells the agent where the narrators are listed (`NARRATORS` of `@beff/aula`), which narrators a video's language has, how to give them (id and name), where the person hears them (the player of a video on https://aula.lucasavila.com/en/, /pt-br/ or /es/) and where the chosen id goes.
- 8a7549d: The hints of aula name no doc file. The hint for a missing `aula.json` gives only the file to create, the hint of a LaTeX error says "MathJax", and the hover of `camera` lists the four camera modes.
- b74afab: `Parsers.Hosts` now requires `language` (`"en" | "pt-BR" | "es"`) on a built page's hosts (#1459 follow-up): the page build always writes it and `aula site`/`aula web` rewrite it from each repository's `aula.json`, so a missing or out-of-union language is a parse failure in the same one-error family as a missing host family, instead of a wrong-typed optional that used to be silently dropped.
- 5d681c3: The engine keeps no narration language between calls: each text rule, chapter pass, cue and caption takes the language of its video. The CLI makes its source maps and its module hooks once, in its entry, and passes them to the commands.
- 9c04831: Ship aula's LICENSE in each package and the license texts of misaki (Apache-2.0) and spaCy (MIT) in `dist/licenses/`, and add keywords to the manifests.
- 47f4586: One step of the engine writes numbers, amounts, units, dates and times as words, for each language, before every narrator (issue #1541). aula-voice and the Phonon voices now say the same words for a cue, and no digit gets to a voice: `1.024` is "mil e vinte e quatro" and "mil veinticuatro", `3,5` is "três vírgula cinco" and "tres coma cinco" (aula-voice read both digit by digit in pt-BR and es), `R$ 3,50` is "três reais e cinquenta centavos", `1 h` is "uma hora" and "una hora", and `02/12/2026` is "dois de dezembro de dois mil e vinte e seis". English keeps misaki's number words. The Phonon runtime no longer reads numbers, currency or dates itself. Captions show the written text, as before.
- 28d5b5c: The bundler and the `theme` fallback of `aula.json` now share one resolver of package exports (#1802). A `theme` specifier that Node's `require.resolve` refuses (an `exports` with only an `import` condition) resolves through the bundler's `resolveBare`, and its errors name paths from the filesystem root like the bundler's.
- e79d103: The CLI downloads a model, voice or music file in one try, with no retry (#1530): a failed download stops the command with an error that names the file, its URL and the reason; run the command again to download it again. In the page of `aula web` and `aula site`, a weight file or a Phonon file that fails to download (a network error, a body cut short) shows the error screen with the URL of the file. `reference/cli.md` of `@beff/aula-method` shows how to keep the asset cache in a user's CI.
- e79d103: A pinned file downloads in one try, with no retry (#1530): a download that fails, is short or has another SHA-256 is an error that names the file, its URL and the reason, and nothing is kept. `AulaVoiceOptions` no longer has `sleep` and `downloadTried`.
- 4666ae6: The page makes the build of the videos, the stills and the slides from its capabilities on first use. The page looks and works the same.
- a1eee4d: The React pages of the web app take the capabilities that they use as a `capabilities` prop. The page uses no React context. It uses `@beff/diy` 0.0.37.
- 100f20c: The page of `aula web` and `aula site` makes its capabilities one time, with only I/O. The worker pool, the narrator, the stills and the slides are made from them on first use. The page looks and works the same.
- 0a40776: JSON is parsed through one adapter (`parseJson`) that returns a `SyntaxError` as a value; the errors a run shows are unchanged.
- 24118f6: A Phonon cue computes aula-voice's layout once (#1365): `tryTime`, `time` and `speak` of a cue share one kept speech, a Phonon timing carries the aula-voice clock of its cue as its reference, and the project's voice is clocked before aula-voice so the aula lookup enqueues no separate cue.
- 24118f6: A Phonon cue computes aula-voice's layout once (#1365): `tryTime`, `time` and `speak` of a cue share one kept speech, a Phonon timing carries the aula-voice clock of its cue as its reference, and the project's voice is clocked before aula-voice so the aula lookup enqueues no separate cue.
- 1359d36: The renderer, the music and voice downloads and the page's app are plain functions that take the capability bag. No factory or interface binds the bag.
- 561c2f5: The player of `aula web` and `aula site` gives each chapter's scene to its render worker at once, on a port of its own, when the page gets it. Before, the scene went with the render worker's `add` task, which waits on the page while that worker is busy, so the scene could stay on the page and cross its thread later, for example while the viewer walked the slides.
- 9061426: The worker pool gives a failed task as a value (`tryRun`) with no rejection, and the narrator tasks of the CLI use it. The commands behave the same.
- 17123bc: pt-BR has a part-of-speech tagger: spaCy's `pt_core_news_sm` 3.8.0 (CC BY-SA 4.0), in the Rust tagger of the engine. The engine loads it when it first needs pt-BR tags, in the CLI and in the browser workers, from the asset cache of each. The asset host serves its weights with their license files, and `aula site --copy-assets` copies them for a pt-BR video. No package has them. A failed download stops the work.
- c03c1d4: `aula site` and `aula web` load the real `@beff/aula-method` from the CLI's bundle instead of a stub, so the timeline and still frames computed by the CLI use the same method as the page. The built workspace gives each video an empty rule set, so these commands and the page show no rule findings.
- d832696: The once-values of the voices, the worker pool, the stems, the clip files and the stage of a rule are lazies of their owner's scope: a failure is kept, with no retry. `randomColor` starts from seed 0 in each run.
- 5b6dbdc: The worker pool no longer exports `attempt`; the top handlers catch their own failures, and work that starts before the caller knows whether it needs the result settles to an `Either`. Behavior is unchanged.
- 446013b: The render worker of the page times its paints with the clock of its capabilities, and only the worker's entry touches the worker's globals. The page looks and works the same.
- da6791d: The packages are split by area (#1531). `@beff/aula` has the sources of the authoring API, and two entries: `.` and `./node`. `./node` has the Vite plugin of the imported files (`aulaFiles`), which was `@beff/aula/vite`. `@beff/aula/vitest` is gone: a kit's Vitest setup file awaits `loadEngine()` of `@beff/aula` itself. `@beff/aula` also exports the chapter runs (`readChapter`, `checkChapter`, `renderChapter`, …), which the `aula` command uses.
- 591941a: A capability is I/O (ADR 19). The bag of a run holds `assets` (aula's own files), `clock` and `runStorage` (the values of one run, in memory) in place of the engine getters and the `lazies` scope. `engine`, `g2p`, `tagger` and `sampler` are plain functions of the bag that keep their value with `once`. `nodeEngine()` of `@beff/aula/node` is async: `await using run = await videoRun(await nodeEngine())`.
- 30faae3: The plan of `aula check`, `aula preview` and `aula export` is in the engine: the videos of a run, the stills and the card frame, the contact sheets, the export steps and the ffmpeg arguments, and the slide text. The stills, the sheets and the exported video are the same. `theme.picture.background` must be a colour `#RRGGBB`. The slide text breaks its lines by their measured width.
- 8980c6b: `@beff/aula` exports the type `RunStorage`, which `RunStorageCapability` shows, and names the layout options of `m.Graph` `GraphLayoutOptions`. The Phonon voices of one run share one model and its queue of sounds: two cues of a voice at the same time no longer mix their sounds. A worker of the page asks for the files of aula by their file names, so a page and a worker of two builds share them.
- a1d6e35: The packages ship the license texts of the Rust crates compiled into the engine wasm (#1609): `dist/licenses/rust-crates-LICENSES.txt` has each crate's name, version, license and license files. `aula site` writes the same file into `third-party-licenses/` of each site.
- 4126fe3: The package no longer ships copies of the two phonon-tts wasm files (10.4 MB) or of the phonon-tts licenses: `aula web` and `aula site` read the wasm files from the installed `phonon-tts` dependency.
- a8bed4f: The packages no longer ship the engine's JS glue on its own (it is in the bundle) or in the source map, and the wasm files have no `name` section and no path of the build machine.
- 24d6f80: One nullish value (#1466): `null` and `undefined` mean the same absent value in this package's types and checks (`== null` / `!= null`, `T | null | undefined`). Well-formed videos behave as before.
- 24d6f80: One nullish value (#1466): `null` and `undefined` mean the same absent value in this package's types and checks (`== null` / `!= null`, `T | null | undefined`). The build's music bed, which used the two spellings for no music and for stems still loading, is now a tagged union (`none` / `loading` / `ready`), and the title card's chapter text in `previewJobs` reads its state from the chapter index. The site bundle's JSON accepts `null` and absent alike for an absent field. Well-formed videos behave as before.
- 09d344b: The engine makes the list of the files of a site and the HTML of each page (`site-files`): the titles, the head, the language and the splash strings of each page, the media types, and the voices, stems and tagger files that a site copies. The built page has no English text: each splash string is a slot that `aula site` and `aula web` fill in the language of the repository, and a string with no translation is an error, not English.
- 9be203a: The engine makes every path of a site: the page of each view of each video and series, the Markdown file of a video, the name of the site bundle and the URL of each hosted file (`<sha256>/<file>` of its host). `aula site` and `aula web` write them into the site bundle and the page reads them from there, so the page of a video whose id has a space or a `#` and its Markdown link use the same path. `aula web` sends the isolation headers that the engine gives, the same that the service worker of a static site adds.
- fd01e45: `aula site` removes exactly the files that the earlier run wrote in the output folder: the site bundle lists every file of its site, and the next run removes them and the folders they leave empty. It no longer removes the files of older aula versions; a site bundle that lists no files is an error that tells you to remove the output folder.
- 6f084db: A voice that is too slow on this device gets a "Use aula-voice" button under the loading indicator, in place of the notice banner. It shows at each wait for the speech of a chapter once the player waited 30 s in total for speech in that video, while the viewer plays and the page is visible. The narrator workers no longer measure the work of each speech.
- 85183f3: The loading splash of `aula web` and `aula site` fits every language (#1527): its rows are one grid, so each label column is as wide as the longest label of the language and every detail starts at the same x; on a phone of 360px the voice's download ("Descargando… 32.4 de 32.5 MB") is no longer cut; and when a script of the page does not load, the whole message shows, with its request to reload, in place of a cut line over a bar and rows that no longer move.
- bae1d54: The web player keeps the decoded music stems for the page (#1101): a video whose bed has a stem that another video of the page loaded does not download or decode it again. The stems stay in Cache Storage across visits, as before. A video still starts only when every stem of its bed is loaded.
- 0e05cf1: `videoRun` takes MathJax as a capability, `tex`, next to `getEngine`. `nodeEngine()` of `@beff/aula/node` gives both, so `await using run = await videoRun(await nodeEngine())` does not change. A bag of your own adds `tex: nodeEngine().tex`. MathJax still loads at the first formula.
- 0d9b31d: The theme part check gives its problems as diagnostics (`themePartProblems`), the narrator's dropped cue is `null`, and a theme specifier resolves as an `Either` whose reason an unresolved theme shows.
- 4a01762: `aula web` logs a failed site build one time and answers each request with the error until the next change. Errors that a caller handles are values, and the render binding keeps its cause.
- a5753c9: A test opens its aula run itself: `await using run = await videoRun(await nodeEngine())`, with `videoRun` from `@beff/aula` and `nodeEngine` from `@beff/aula/node`. `videoRun` takes a DIY capability bag (`Capabilities<EngineCapability>`): `@beff/aula` now depends on `@beff/diy` and exports the types `EngineCapability` and `EngineClient` (what `getEngine` gives). The setup module `@beff/aula/vitest` is removed: delete its `setupFiles` line from your Vitest config. An `m.*` call outside a run is an error that names `videoRun`. The accent-contrast check of a theme runs when the video is resolved, not when `AulaVideo` is called.
- 8e1f0b9: The player of `aula web` and `aula site` links only to the aula homepage (#1529, #1550). The aula link of the control bar opens https://lucasavila00.github.io/aula/ in place of the GitHub repository, and its name is "Made with aula (opens in a new tab)". The Info dialog has no link: "Made with aula." is plain text (the "How to make a video like this" link is gone), and the commit of a Pages build shows as text, not as a link to GitHub.
- e0ae57d: The aula-voice weight file of each language is now 17.2 MB (34.1 MB before): int8 for the acoustic stack and the head blocks, f16 for three head tensors, float32 for the rest (format `AVW2`). The engine decodes it to float32 at load. The durations and the word times do not change. The first cue waits for half the download.
- e0b04cb: The engine speaks a cue of aula-voice in one call (#1662): the G2P of the language, the token batches, the model calls, the word starts and the pace run in Rust, in the engine. The word starts are samples now, with no millisecond grid, so the word times of a cue can move by up to one millisecond. `aula tokens` reads its batches from the same engine call. The weight file of aula-voice is written by the engine too.
- b761175: A file shared by voices downloads once.
- b22720b: The kept cue times of the narration are the engine's own kept timing type in `aula-voice`, with no copy between the narrator and the engine. The cue cache files and the times of `aula check` are the same.
- 675081e: A site downloads the voice model (34 MB) only on a page that plays a video. The landing page and the page of a series do not download it. A move from them to a video starts the download.
- b4e8d71: `aula web` serves the pt-BR and es aula-voice weight files at `aula-assets/<sha256>/aula-voice.avw`, the path the page asks for and `aula site --copy-assets` writes; it gave 404 before.
- 44ad714: A page's voice download takes only its own language's weight file, and a broken Cache Storage shows an error instead of downloading the file again on each visit.
- f5e07bb: The engine reads and writes the scene header and the WAV files; no TypeScript reads their bytes. The sampler gives the size, the frames, the background and the pictures of a loaded scene, the engine checks the WAV file of each music stem, and it writes the WAV file of `aula export`. The files and the error texts are the same.
- 679cb4b: The build worker of the page makes its capabilities one time, with only I/O; the build, the stills, the slides and the downloads of the voices are functions of the capabilities. The page looks and works the same.
- 625aa48: The worker pool now keeps its policy in one place (`aula-project`): the memory of one worker is 512 MB for both the CLI and the web player, the one-task-at-a-time loop and shutdown handling are shared, and the pool size rules (`physicalCores`, `browserSize`, `phononWorkers`) are in the core. The web player's pool sizes are unchanged.

## 0.33.0

### Minor Changes

- 156da68: Spanish narration (es-419) (#1418): a repository whose `aula.json` has `"language": "es-419"` is tokenized with eSpeak NG `es-419` through a port of misaki's `EspeakG2P`, then Kokoro's token table (`aula tokens --language es-419`). "cielo, zapato, lluvia" gives `sjˈelo, sapˈato, ʝˈuβja`: no /θ/, and /ʝ/ for `ll`. The Spanish lexicon rules read units after a number, symbols alone, file names, powers, amounts in dollars and percents as Spanish words, with decimals written with a comma and thousands with a point; no English rule runs. There is no bare `es` language and no Spain voice. The `aula/aula` weights for es-419, the example repository and the method limits are follow-ups.
- ab16e46: Latin American Spanish narration (es-419) (#1418, #1440): a repository whose `aula.json` has `"language": "es-419"` speaks with its own aula-voice model (release v0.0.1-es-419, trained on Kokoro `ef_dora`), never with the English one. The player shows its text in Spanish, and the subtitle track of `aula export` is `spa`. The estimate speaks 16.0 characters a second. `fast-chapter` is 165 words a minute and `long-paragraph` 40 words for an es-419 repository, as for pt-BR. The 25 Phonon 40M es voices (CC BY-NC 4.0, non-commercial: they show the notice) speak es-419 videos: the `es-mx` voices first, then the `es-es` voices. `fixtures/language-es` is the example repository.
- 474f50d: No default parameters outside the Manim CE API (#1469): the exported functions of the CLI that had a default now require that argument explicitly — the `json`/`includeDrafts` of `check` and `checkRepository`, `timeline`'s `json`, `preview`'s `noGuides`, `exportVideo`'s `format`, `videoFormat`'s height and fps, the `view` of `videoHtml`, the `flags`/`values` of `run`, the worker URL of `nodePool`, the `load` of `createNodeBundler` and `serveTasks`, and the `lexicon` of the tokenizers. Pass the former default explicitly (`false`, `720`/`60`, `"video"`, …).
- 8b7aff2: A video is derived from its inputs in one place (#1461). `AulaVideo` and `AulaSeries` keep only what their author wrote: a video's `theme` is its own theme part. Its complete theme, its voice and its language are derived in one place, from it and the inputs of the run: the repository's theme and language, the viewer's pick or `--voice`, and `--notice`. A change of any input resolves the video again, so nothing that depends on it stays stale. The non-commercial voice notice follows the voice that speaks (#1460): a pick of a Phonon 40M voice in the player shows it, and it comes first, before the video's own notice.

### Patch Changes

- 0ce5fef: Outside data is parsed with Beff, in one error of its failures, instead of hand-written field checks with silent defaults (#1450): a package.json `exports` is parsed as one type shared by the bundler and the theme resolver (strings, fallback lists and conditions), and a package that gives no target is an error naming its package.json instead of a default `index.js`; the hosts of a built page are parsed before `aula site` rewrites them or adds the pt-BR language; the videos of an older run's site bundle are parsed, and a bundle that gives no videos is an error naming it instead of an empty list; and the package's own `web/shared.json` and version are parsed. Data aula wrote in the same run (pool worker messages and data, the engine modules posted to a worker, the parity harness values, and a theme part after its validation) is read as its type with no checks. Well-formed bundles, sites and packages behave as before.
- a54075d: The pinned voice files' conversion and the kept cue times are validated with Beff parsers (#1450): a malformed safetensors header or `config.json` of the raw release, and a kept cue entry of another shape from an earlier run, fail with one error built from the parser's paths and messages, instead of hand-written shape checks with silent defaults. A downloaded file's `Content-Length` is unchanged in effect: the header is optional in HTTP, so an absent or invalid length skips the length check, and the pinned SHA-256 still gates every accepted file.
- b74afab: No page assumes English any more (#1459 follow-up): the `language` of a repository's `aula.json` is required declared data end to end — `aula site`/`aula web` always write it into the page's hosts element, `Parsers.Hosts` requires it (a page whose hosts lack a `language`, or give one outside `"en" | "pt-BR" | "es-419"`, fails at load with the one Beff-failures error instead of silently showing English), and the app, the splash generation and every helper take the declared language as a required argument. A language with no catalog (today `"es-419"`) still shows the English reference catalog by the i18n resolver's fallback; that fallback is the catalog mechanics, not a page-language assumption. Sites and pages built by this version declare their language explicitly and behave as before.
- cacee0e: `aula check` gives notes in every language (#1462): the provider notes now run for pt-BR and es-419 as they do for English (Phonon has pt-BR voices), and a language with no ambiguous list and no dictionary to miss gets one `missing-data` note naming that, instead of no notes at all. A note is not a finding: counts and exit code are unchanged, and English output is unchanged.
- 24d6f80: One nullish value (#1466): `null` and `undefined` mean the same absent value in the CLI's types and checks (`== null` / `!= null`, `T | null | undefined`). The Beff formats of outside data the CLI reads — a project's `aula.json`, the page hosts, an older site bundle, and the `package.json` files of the tree — accept `null` and absent alike for an absent field. Well-formed projects, bundles and packages behave as before.
- f8993e7: The web app's own text now follows the `language` of the repository's `aula.json` (#1459): a `"pt-BR"` repository shows the player controls and loading waits, the settings menu and its dialogs, the side column and the slides, the splash, and the error and stale-page screens in Brazilian Portuguese (visible text, `aria-label`s and tooltips alike), and an `"en"` repository shows the English text exactly as before. The strings live in one catalog per language (`ui-catalog/` of `@beff/aula-video`, the English catalog defining the key set), resolved by the one `uiStrings` entry point with an exact → base subtag → English fallback, so an unregistered language or a missing key shows English; interpolations are `{param}` templates and plurals use `Intl.PluralRules`. Adding a language is one catalog module and one registry entry. The descriptions of the voices, the bug report and messages code throws keep their English text.

## 0.32.0

### Minor Changes

- 3c42e96: `aula.json` requires `language` (#1449): `"en"` or `"pt-BR"`, as in `{ "entry": "./index.ts", "theme": "./theme.ts", "language": "en" }`. English is `"en"`: it covers the British and the American voices. A missing `language`, a field that is not in the format, or a value of the wrong type is `bad-aula-json`, with the error of the format.
- f5c3c08: `aula.json` takes its `theme` from a package (#1444): a `theme` value that does not start with `./` or `../` is a package specifier, resolved like an import from the folder of `aula.json` (the `exports` field included), as `{ "entry": "./index.ts", "theme": "my-kit/theme" }`, where the kit exposes its theme as the default export of that subpath. Several repositories can then share one kit's theme with no forwarding `theme.ts` in each. A value that starts with `./` or `../` stays a relative path, and `entry` stays a relative path. The bundle of `aula web`/`aula site` imports the same specifier from the declared repository, so both paths load the same module. A specifier that does not resolve, or whose default export is not a theme part, is a `bad-entry` error naming the specifier.
- 3c42e96: Brazilian Portuguese gets the 12 Phonon 40M voices (#1438), for example `phonon/debora`. They are CC BY-NC 4.0, so they are non-commercial: a video narrated with one shows the notice "Voice: Phonon 40M by Gradium (CC BY-NC 4.0). Not for commercial use." on every frame, on its pages and in the MP4 metadata of `aula export`. No theme part and no `--notice` removes it. The player's dialog marks these voices "non-commercial". Each Phonon voice speaks only the language of its model (`speaks`), and a voice of another language is `voice-language`. English does not change: every English voice is Apache-2.0 and free for any use.
- 16542f8: Brazilian Portuguese narration (#1429): a repository whose `aula.json` has `"language": "pt-BR"` is checked, previewed, exported and played in Brazilian Portuguese. `aula/aula` speaks it with the aula-voice model of pt-BR (release v0.0.1-pt-br, distilled from Kokoro's `pf_dora`), read by eSpeak NG `pt-br` through misaki's `EspeakG2P` with aula's Portuguese lexicon rules (units after a number, symbols alone, file names, powers, amounts in reais and percents; no English rule runs). Its durations time `check`, `timeline` and `preview` as English does, `export` writes `por` on the subtitle track, and the example repository `examples/language-pt-br/` shows it. The method's limits for pt-BR are 165 words a minute and 40 words a paragraph (given in the repository's `theme.ts`); the estimate speaks 15.7 characters a second.

## 0.31.0

### Minor Changes

- 951c7a6: `aula.json` declares the repository, its entry module and its theme (#1425, #1427, #1435, #1433): a file beside a repository folder with two fields, `{ "entry": "./index.ts", "theme": "./theme.ts" }` (both paths relative to the file; any other field, or a missing one, is a `bad-aula-json` error). Each command looks for the nearest `aula.json` from the folder given upward, stopping after the first folder with a `.git` or at the filesystem root — never at a parent `index.ts`. When one is found and the folder given is not its folder, the command fails and runs nothing with `error[not-repository]`, naming the declared repository and the command that selects the video there with `--video <id>`, instead of silently running on the video folder without the repository's theme and settings. At a declared repository the `entry` module loads by its declared name (no file name is special) and the `theme` module's default export is the repository's theme part, laid under the series and video `theme` parts; a missing entry or theme module, a load failure, or a wrong default export names the `aula.json` (`bad-entry`/`not-entry`). With no `aula.json`, commands load `index.ts` with no repository theme, as before. `base` is removed from `AulaVideo` and `AulaSeries` (giving it is now an unknown-field error) and `theme-no-base` is gone: a repository that wants only the core writes `export default {}` in its `theme.ts`. `method()` stays, as the factory a `theme.ts` uses.
- 3fd38c3: `aula check` takes `--video <id>` (#1426): `aula check <folder> [<chapter> ...] [--video <id>] [--json] [--include-drafts]`. With `--video`, it checks only that video, loaded from the series module the folder gives, so the `base` and `warningsAreErrors` of the series apply, and chapters are allowed with it. With no `--video`, a series is still checked every video with no chapters, and chapter names stop with an error that lists the video ids and says to give `--video <id>`, as `aula timeline` does. On a folder of one video, `--video` must name that video.
- d9fa965: Rename a chapter's `rows` to `timeline` (#1419): `AulaChapter({ rows })` is now `AulaChapter({ timeline })`, with no alias for the old name — a chapter that gives `rows` is an error (`AulaChapter: a chapter has no field rows`), so rename the field in each chapter module. The type `Row` is now `TimelineItem` (`SayRow` is `SayTimelineItem`), the items of a chapter in time order are its timeline, and `aula timeline --json` gives each chapter's `items` instead of `rows`. Finding and error messages say item and timeline instead of row.
- be961ea: `aula tokens --language pt-BR` gives Kokoro v1.0's token ids for Brazilian Portuguese: eSpeak NG `pt-br` through misaki 0.9.4 `EspeakG2P`, with the version left unset, then the same batches and the same token table as the British path. The flag takes no folder. With no `--language`, the tokens stay the British ones. It runs in the engine, with the eSpeak NG component. It needs no Python (#1422).

### Patch Changes

- 7a9397b: A download of a pinned file that fails in transport, with HTTP 5xx, short or with another SHA-256 is tried again up to four times, after a wait that doubles each time, and each failed try is logged with its reason. A failure that remains names the URL and why it failed, for a transport failure the code of its cause (#1428).

## 0.30.0

### Minor Changes

- bf20979: The style rules of `aula check` move out of the core into `@beff/aula-method` (#1392). The core holds no style rule: it gives read-only facts (the stage after each animation, with measured boxes and a spatial query, the text of each paragraph and chapter, the narrator's clock of each move and paragraph, the videos of the folder) and calls the hooks of the rules of the theme, `theme.ruleSet` (`Rule`, `Hooks` and the fact types are exported from `@beff/aula`). `rules` of `@beff/aula-method` has every rule that was in the engine, with the same codes, messages and hints; a kit gives them in the `ruleSet` of its theme, and adds its own rules on the same API. `paragraph(notes, check)` loses its `check`, and `Check`, `Finding`, `CheckedParagraph`, `CheckedChapter` and `Screen` are removed: a paragraph check is now a rule with a `paragraph` hook. A video whose theme gives no rules gets no style finding. A rule that throws is an error (`rule-threw`).
- bf5ac3c: `AulaVideo` and `AulaSeries` take `warningsAreErrors` (#1409): when the resolved value is `true` (the video's own, else the nearest series above it), `aula check` reports each warning of the video as an error — a finding of a rule of the theme or of a kit (`s.warn`) prints as `error[<code>]`, counts as an error in the count line (`--json` gives `severity: "error"`) and makes the exit code 1. A note is not a warning and does not change, a rule that is off gives no finding, and `timeline`, `preview` and `export` keep the warnings as warnings. The default is false.

### Patch Changes

- b62d451: Each package ships its `CHANGELOG.md` in its tarball, so a bump finds the release notes in `node_modules`, and each README has an Upgrading section that points to it (#1401, #1399). The entries of 0.28.0 and 0.29.0 now also state the migration for `caption-overlap` (move each flagged text above y −2, Pictures 12), for `layout-contrast` (use a colour with a contrast of 4.5:1 or more on its background) and for the removal of `--voice` from `check`, `timeline` and `preview` (remove it from each script that passes it to those commands).
- 74cc3fa: The music bed has an arc of instruments across the chapters: the pad and the bass play in every chapter, the pulse joins from a quarter of the way through the video, and the piano from half way. A video of one chapter plays all four. Each instrument keeps its level, its duck and the level of the bed in each set, so no set gets more gain: the bed starts up to 1.3 LU quieter and comes up to the level it has today in the second half of the video. An instrument that enters comes in with the crossfade of 2 seconds between the two chapters, with no fade of its own. The API does not change.
- e22f17e: `phonon-tts` is upgraded from 0.8.2 to 0.8.5 (#989), removing the pnpm patch that added its `./raw-threads` export: upstream now exports the thread build, so the player's first Phonon cue uses it with no patch.

## 0.29.0

### Minor Changes

- 612831e: `aula export` chooses its resolution and frame rate (#1378): `--resolution <720|1080|1440|2160>` gives the height in pixels (the width is the height × 16 / 9), and `--fps <30|60>` gives the frame rate. By default it is 1280 × 720 at 60 fps, as before.
- 1ba872e: `aula check`, `aula timeline` and `aula preview` time the narration only with the durations of aula-voice (#1384), as `aula check` already did (#1362): they make no audio, run no Phonon and do not read the narrator of the theme, so their result no longer changes with the voice of a run. `--voice` is removed from `check`, `timeline` and `preview`; only `aula export` keeps `--voice`, the narrator of the theme and the clock of the audio. The predicted clock is close to the clock of the sound (the largest cue-length difference over the paragraphs of `projects/` is 0.39 s), so a timing finding near a limit can move by the difference. Remove `--voice` from each script that passes it to `check`, `timeline` or `preview`.

### Patch Changes

- 3897f38: `aula check` gives the provider notes for the two providers in each run (#1385): a word with phonemes and no `say` gets a note for `phonon`, and a word with a reading only for `phonon` gets a note for `aula`, whatever the voice of the run. Before, only the provider of the voice of the run got its notes.
- 8a8a722: `aula check` warns `layout-contrast` when a text has a contrast below 4.5:1 on its background (#1387): after each move, each visible text (the chrome included) is measured against the frame background and the filled regions drawn under it that cover it, mixed in draw order; a text over a picture is not checked. A fade or colour change that passes through low contrast mid-move is not flagged. To fix a warning, use a colour with a contrast of 4.5:1 or more on its background.
- 24118f6: A Phonon cue computes aula-voice's layout once (#1365): `tryTime`, `time` and `speak` of a cue share one kept speech, a Phonon timing carries the aula-voice clock of its cue as its reference, and the project's voice is clocked before aula-voice so the aula lookup enqueues no separate cue.
- 5a82936: The side column of the page (#1393) shows the playlist box first, above the title block of the video: the series, then the video, then the errors, the tab bar and the panel, in each layout. In the narrow, medium and short layouts the side column follows the player, so the playlist box comes directly after the player. The playlist box itself does not change. Patch, as in #1345: a user-visible change of the page, which the published packages ship.
- b761175: A file shared by voices downloads once.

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
- af0bfe5: One line on stderr when the first worker of the pool starts (#1366): `aula: worker pool: 4 workers on 8 cores`. The size is the one the pool was sized with (one worker for each core this process may use, and not more than the free memory holds), and the cores are the count behind it, so the size of a run can be read at once instead of counted from the lines that load a voice in each worker. A command that starts no worker writes no line. The output of a command that narrates or renders gains this one line; nothing else changes.
- 07867e6: Slides (#1355): on the slides page, Left and Right now step the slides wherever the focus is in the app — on Next, Previous, a progress dot, a Chapters-list link, a tab, a select or the body — including right after clicking one of those controls, with no other click needed. The one exception is a text field (`input` of a text type, `textarea`, `[contenteditable]`), where Left and Right move the caret and the slides do not move. Home and End keep their rule: they walk the slides only when the focus is not in a link or a button.
- 291b25a: Slides (#1348): on the last slide of a video the round Next button (›) is now disabled, as it is on the last slide of the last video, instead of a link to the next video's slides. The slides never go on to the next video; the viewer chooses another video with the playlist box of the side column, as in the article.
- 391ae87: Slides: the move between two paragraph slides is timed by the clock, on one smooth curve. It does 90 % of the way in 0.6 s, then a long, soft tail settles at 8 s. A slow paint skips frames, and the move still ends on time.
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
- 1d3d0ac: `aula preview --no-guides` leaves out the dashed guide of the safe area from the stills, so each still is the frame as the player and the export show it (#1308). Without the flag, the stills draw the guide as before.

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
- c4b089d: `aula web` now serves a video page at its path without a trailing slash (`/<video>` and `/<video>/article`), as a static host does, instead of answering 404. A path that is not a file of the site is still 404.

## 0.24.0

### Minor Changes

- 2fc505c: Article stills (#1265). The article of each video shows a picture below each paragraph's text: the last frame that shows only that paragraph's completed picture, painted in the browser by the web app when the article page loads, one still at a time in document order, with the player's engine (sampler and painter), and kept in RAM so each still is painted once. `aula site` writes only the placeholders (chapter and frame) and no picture files; `aula web` serves the same pages. The stills always come with the article (no new theme field), and no view changes yet (the slides page comes with #1262).
- 94991a1: Views of a video (#1260, #1261). `aula site` and `aula web` write an article for each video: `<video>/article/`, with all its text on one page: a heading for each chapter, then its paragraphs. It shows no sources and no other notes for the author. The player and the article have a view switch (Video, Article) under the title. Under the title, the playlist box shows the series and the place of the video, and opens the list of videos. The tabs are Chapters and Transcript. The title card has the chapter row "0.". The theme field `page.article` (default `true`) turns the article off.
- 6b987f9: Text export for agents (#1263): `aula site` writes `<video>/index.md` for each video whose theme leaves `page.article` on — its title, chapter headings and paragraph text as Markdown — and `llms.txt` at the site root listing them; `aula web` serves the same files. Each page of such a video links the file with `<link rel="alternate" type="text/markdown">`, and the title block's Markdown button (next to the Video/Article switch) opens it in the browser as text. A video with `page.article: false` has none of these.
- 9d31c5f: The Markdown link (#1263) is now a segment of the view switch: Video, Article and the small `MD` segment sit in one `nav`, and `MD` opens `<video>/index.md` as text. It shows only when the video has its article, and it is not a view (no `aria-current`).

### Patch Changes

- cea3523: Player: the control bar has an aula link, between Settings and Full screen. It opens the aula repository in a new tab. The Info dialog says "Made with aula", with the same link (#1253).
- 157a748: The CLI package README links to the narration docs for the aula-voice release, its model card and the downloads, in one place.
- dfcd7b7: The Node and CLI packages keep one copy of each shared helper, in the lowest package all its users import, and the copies that disagreed now act the same (#1269):

  - `@beff/aula` exports `tagText`, and `@beff/aula-method`'s `paragraph` uses it: a bad escape or a line break in its text is the core tag error at its line, not a plain error with no mechanism message.
  - `aula check` prints the total time of a series with `formatDuration`: 119.6 seconds is `2 min 0 s`, never `1m 60s` (`0.0s` is now `0.0 s`).
  - A missing ffmpeg is the same `AulaError` (`ffmpeg is not on the PATH`, hint `install ffmpeg`) from `aula export` and from a render task's ffmpeg: one spawn helper in the CLI, with an optional stdin feeder.
  - `aula site` and `aula web` read a package in `node_modules` where the host really loaded it (the nested copy `aula export` uses), and a file named `..x` inside a folder is inside it.

- f1cc221: Player: each submenu of the settings menu starts with a short note that says what the setting does; the note is also the accessible description of the row that opens the submenu and of the open menu. The Spoken word row is now "Highlight spoken word", and each submenu's reset says what Auto is: "Auto: the video's value (<value>)", and for Appearance "Auto: the browser's mode (<value>)" (#1266).
- 9abd8f8: Player: the splash keeps one copy of the page colours, and one meaning of MB (#1270):

  - The page tokens (`--aula-page-*`), the default accent and error are `PAGE_TOKENS` of `@beff/aula-core/page-tokens`, put inline in the head before the splash's style (and in a static view's page); `app.css` does not declare them again. The splash uses the tokens in each mode (its grey text is `--aula-page-fg-2`, and a waiting row is the same, so its text has 4.5:1 contrast in light and in dark mode).
  - `megabytes` is the one function of `@beff/aula-core/run` (1024² bytes, one decimal), used by the splash's voice row and by the picture and clip size messages: a file of one size shows the same MB in the splash and in the CLI. The splash no longer divides by 10⁶ or rounds above 10 MB.

## 0.23.0

### Minor Changes

- c35a452: The captions of the player sit higher by default: 8 % of the picture height above its bottom edge, not at the edge (#1159). They still move above the bar while the controls show. Two new rows of the settings menu, after Captions: Caption position (Bottom or Top) and Caption colours (White on dark or Yellow on dark). Each row shows "Auto · <value>" for the video's value, and has "Use the video's value"; the browser keeps a pick (`aula.captions.position`, `aula.captions.colors`). The theme has two new fields for their defaults: `captions.position` (`"bottom"`, the default, or `"top"`) and `captions.colors` (`"white-on-dark"`, the default, or `"yellow-on-dark"`). The exported MP4 does not change.
- 210b7c6: The page of the player takes its colours from the theme of the video (#1157). The accent of the page (the selected tab, the chosen row, the times of the transcript, the focus ring) is `theme.page.accent` in the mode of the page, and the player box (the bars around the picture) is `theme.picture.background`. The soft accent of the chosen row is now 12 % of the accent on the page. Breaking: each colour of `theme.page` must be `"#RRGGBB"`, with a contrast of 4.5:1 or more on the page of its mode and on its chosen row; else the call that gives it is an error with the new code `accent-contrast`.

### Patch Changes

- ab1199a: Player: the settings menu shows only Captions, Narrator, Speed, Advanced and Info. Advanced opens a submenu with Spoken word, Caption position, Caption colours, Pauses, Music and Appearance (#1245). The kept settings do not change.
- e0761e3: Chapters tab: a new start or a new length of the video no longer makes the rows again. Each row keeps its button and gets its new text, so the keyboard focus on a row stays while the build runs.
- ae5581c: The player no longer maps error stacks through the source map.
- ee935c4: Player: at a faster speed, the camera motion and the music stay at 1× (#1247). The camera keeps its period in real time, and the music plays at its own tempo, with its ducks under the faster speech. The narration (with the same pitch), the pictures, the captions and the clips still go faster. `aula export` does not change.
- 98864ce: The player loads the stems of a video's music all at the same time, not one after the other. A video starts after all its stems are loaded, so a click on a video now waits for the slowest stem, not for the sum of the stems.
- c50d758: Player: the Transcript tab shows the text of every chapter at once, in grey, before its speech is made. When the chapter's times come, the same rows get the times and the word marks. A click on a grey row plays from the start of its chapter (#1252).
- 6b00c62: `aula web` prints each change that it sees, one line for each fact: a video added or removed, a new order or new titles in the list of videos, the changed files of each video (relative to its folder), and each changed file that no video folder holds (#1230). User-code errors in `aula web` and `aula site` now name the user's files, not the temporary bundle file: the CLI maps their frames through the bundle's source map, as the app does.

## 0.22.0

### Patch Changes

- Transcript tab: a new chapter no longer makes the rows of the other chapters again. The rows of unchanged chapters stay, so the keyboard focus on a time button stays (#1231).
- 1fadafb: Player: each row of the Chapters tab shows the chapter number, the same number as on the chapter card. The title card row has no number. The start of the chapter now shows under its title (#1223).
- d611a64: The CLI shares the machine with other programs (#1221). Before it starts a worker, the pool reads the free memory, and it starts the worker only when 1 GB stays free after the 512 MB of the worker. So a second `aula` command that runs at the same time starts fewer workers. When a task or a worker ends, the pool reads the free memory again and grows, up to one worker for each core. When tasks wait, no worker runs and the memory holds none, the command waits for memory up to 60 s: every 5 s it reads the free memory again and writes one line on stderr. If no worker can start after 60 s, the command stops with an error that gives the numbers and says to run it again later. The main thread and each worker thread run at nice 10, so the desktop stays responsive. The output does not change.
- 5f6f1d0: `check`, `timeline` and `preview` keep the clock of each cue (its word times and its length) in `node_modules/.cache/aula/cues/` of the aula install. The next run times only the cues that changed.
- a738dc3: Player: a pick of a speed during play no longer stops the page with the error "it would wait with no end". After a change of the speed, the build now starts to mix the chapters again before it sends its new state, so that state says that the build works (#1219).

## 0.21.0

### Minor Changes

- 21d71ff: The `aula` command has one table of its commands: the parser, the list of the commands and the help of each command come from it (#1142).

  - `aula <command> --help` and `aula help <command>` print the usage of that command: its line, its arguments, its options and its description. `aula help` and `aula --help` print the list of the commands.
  - `aula --version` (or `-V`) prints the version of `@beff/aula-cli`.
  - Breaking: `aula` with no command prints the list of the commands on stderr and exits with code 1.
  - Each argument error has one form, with the hint `` run `aula <command> --help`  ``: `missing <out>`, `unexpected argument <x>`, `unknown option -j` (also a short option), `--json is given two times`, `aula check takes no --video`.
  - `--port N` and `--host H` are now written `--port <port>` and `--host <host>`.
  - METHOD.md links to the command list of the CLI and does not copy it.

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
- b9ecf86: Breaking: the API of `m`, the mobjects and the scene `s` has only Manim CE's names (#1133). These aula names are gone; use the Manim way:

  - `mob.becomePointsOf(other)`: `mob.become(other)` with an object of the same shape.
  - `s.canvas()`: `s.getTopLevelMobjects()`, or `m.VGroup(...s.getTopLevelMobjects())` for one group.
  - `mob.fitWidth(w)`: `if (mob.width > w) mob.scaleToFitWidth(w)`.
  - the `numDashes` option of `m.DashedLine`: `dashLength`, or `m.DashedVMobject(m.Line(a, b), { numDashes })` for an exact count.
  - `m.Polyline(...points)`: `m.VMobject().setPointsAsCorners(points)`.
  - `m.settle(anim)`: `anim.begin(); anim.finish();`.

  `m.VMobject()` is now named `VMobject` in errors (it was `VGroup`). The few names that are not in Manim on purpose are in the table "Names that are not in Manim" of the API docs, and a test fails on a new one.

- 7290fd8: The settings menu of the player has two new rows, to try other values while you watch (#1115): **Pauses** (the pause between paragraphs and between sentences) and **Music** (the level of the bed, the duck of each instrument and of the title card, and the times of the duck). Each row shows "Auto · <value>" for the video's value, has a number field for each value and a reset ("Use the video's value"), and is kept in `localStorage` (`aula.pauses`, `aula.mix`). A change makes the video again from the place that plays. The video module and `aula export` do not change.
- b306c03: Each setting of the player (the narrator, the captions, the speed) is the video's value or the viewer's value (#1158). With no kept choice, the setting is the video's value, from the theme of the video: `theme.narration.narrator` for the voice and `theme.captions` for the captions (the speed is 1×). The menu shows "Auto · <value>" for the video's value, and the viewer's value alone with a mark. A pick keeps the viewer's value for each video of the site, even when it is the value of the video; "Use the video's value" at the top of the Captions and the Speed submenus (and "Use recommended" for the narrator) goes back to the video's value and removes the kept key.
- 6e2b14e: The player has a speed in its settings menu: 1×, 1.25×, 1.5×, 1.75× and 2×. The voice keeps its pitch: the engine stretches the sound of each chapter in time (WSOLA), and the picture follows the same clock. The page keeps the speed for the next visit. `aula export` stays at 1×.
- 36d8265: Breaking: `@beff/aula` no longer exports `phonemize`. Test a reading with the CLI: `aula tokens <folder>` reads JSON lines `{"text"}` on stdin and prints the phonemes that the narrator reads, with the lexicon of the video of the folder (#1131). The skill and the docs name only this way.
- 063e36e: `aula timeline` is the one text view of a video (#1130). It prints each finding of `aula check` under its row, the notes, the pace and the count line of `check`, and it exits with code 1 on an error. With an error, the rows have `-` in place of a second. `aula timeline <video> <chapter>:<line>` prints only the paragraph of that line. `aula timeline --json` prints the whole model of the video: the keys of before stay, with the counts of `check --json`, the findings and the notes, and each row with its line, second, text, findings and the name of its still.

  Breaking changes:

  - `aula script` is removed. The agent reads `aula timeline`; the person reads and hears the video in `aula web`.
  - `aula preview` writes only pictures: no `moves.md` (#1124). It prints no warnings: the errors that stop it, the paths of the contact sheets, and the count line.
  - `aula check` prints its findings in the order of `aula timeline`.

  The skill says "run `aula timeline`" in place of "read `moves.md`", and the `[preview]` tag of RULES.md is now `[core]`.

### Patch Changes

- 4df00ce: The player page of `aula web` and `aula site` has a new layout (#1202, #1203, #1204):

  - No header. Each layout has four parts, in this order: the player, the title block, a tab bar (Chapters, Transcript, Videos) and the panel of the selected tab. The panel is the one part with its own scroll and fills the height that is left (240 px or more); it scrolls itself to the current chapter or caption block. In the wide layout the player is alone in its column, as high as the viewport, and the side column has the title block, the tabs and the panel: the page does not scroll.
  - The tabs follow the WAI-ARIA tabs pattern: Left, Right, Home and End move between them. Chapters is selected at the start; a list of one video has no Videos tab. The title of the site is the heading of the Videos panel.
  - The transcript is text: for each drawn chapter its heading, then its caption blocks, each with its time as a button. A click on a word or a time plays from there.
  - The Videos panel shows the number of the chosen video, as of each other video.
  - The versions of aula and aula-voice and the commit moved from the footer into an Info dialog: a right-click on the player opens the player's menu with Info, and Info is the last row of the settings menu.

- 753509d: The `aula` command turns on Node's compile cache (`module.enableCompileCache()`), in the main thread and in the workers of the pool: a command starts about 0.1 s faster (#1166). The cache is in `NODE_COMPILE_CACHE`, or in `node-compile-cache` in the temp folder.
- dfa6a06: `aula check`, `aula timeline` and `aula preview` send the cues to the narrator while the order pass runs its checks, not after it: the order pass lets the worker pool run between chapters, so the pool starts its workers and gives them the cues during it. The narrator reads and hashes aula-voice's weight file once for each command, in one read. An error of the order pass is the result, with the same output as before; the cue work in progress then ends with the command.
- afc8a03: `aula export` is only to give a file to a person. The method, the docs and `aula --help` now say so, and give a table of the command for each check: `aula check`, `aula timeline` and `aula script`, `aula preview`, and the person in `aula web`.
- cd43953: `aula preview` draws its pictures about 3.5 s faster for a chapter of 88 s (#1170): the PNG files are encoded with fdeflate (`png::Compression::Fast`), a contact sheet tiles the pictures that the renderer drew instead of decoding their PNG files again, and each contact sheet is one task of the worker pool, so the idle workers draw too. The pixels of every still and sheet are the same; the PNG files are about 2× bigger.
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
- c3843b2: One rule for the workers (#1172). The commands (`check`, `timeline`, `preview`, `export`) start a worker for each cue that waits, up to the pool size, at once: a one-chapter command no longer waits for a queue of 4 cues for each worker (#1171). It uses more memory (about 340 MB for each narrator worker); the pool size still holds the workers to the free memory. The player's build uses all the workers while the video is paused or not playing yet, and at a seek, a stall or a new voice. While the video plays, it uses only the workers that make each next chapter ready 20 s before it plays, from the measured speed of the voice and the play speed: a far chapter uses 1 worker (#1164).
- 5adce21: Breaking: the style of a video is one field, `theme` (#1157). A theme has four groups: `picture` (the colours, sizes and fonts of today's theme, and the font files `fonts` and the `card`), `narration` (`narrator`, `paragraphPauseSeconds`, `sentencePauseSeconds` and the `lexicon`), `captions` (`on`, `size`) and `page` (`accent`). `m.theme` is the complete default theme. `AulaVideo` and `AulaSeries` take a part of a theme (`m.ThemePart`): the parts are laid over `m.theme`, from the repository series down to the video, and for each field the nearest part wins; the font files and the words of the lexicon add up. `m.mergeTheme(...parts)` lays parts over each other in code, for a kit with a video.

  `aula check` (and each define call) reports a group, a field or a value that a theme does not have, at its line.

  To upgrade:

  - `AulaVideo({ theme, card, fonts, lexicon, recommendedNarrator, pauseBetweenParagraphsSeconds, pauseBetweenSentencesSeconds })` becomes `AulaVideo({ theme: { picture: { ...theme, card, fonts }, narration: { lexicon, narrator, paragraphPauseSeconds, sentencePauseSeconds } } })`; the same in `AulaSeries`.
  - A kit exports one part of a theme: `export const theme: m.ThemePart = { picture: { … }, narration: { lexicon } }`. A video that adds to it: `theme: m.mergeTheme(kit.theme, { narration: { narrator: "phonon/maeve" } })`.
  - `Heading.theme` is the complete theme of the video: read `heading.theme.picture.accent`, not `heading.theme.accent`.

- cd51447: The web page no longer shows the error screen when it loads again by itself: on the first visit to a static host (the isolation service worker) and after a deploy (a stale entry script). The reload stops the work of the page; the errors of that work are not crashes.
- 3cacc89: The scene keeps a position and a stroke width to 0.001 px, as the outlines, not to 0.01 px. A pruned key was within 0.01 px of the rounded numbers, so with the rounding a point could be 0.015 px from its place: an object whose speed changes (a stream whose `rate` tracker a move animates) drew frames that differ from the recording that keeps every look (#1148).
- 5ca93c2: The player marks the word that is spoken (#1198). The Transcript panel draws each word of a caption block as its own span and marks the word at the position, and a click on a word plays from its start. The Spoken word row of the settings menu (off by default, kept as `aula.captionWords`) marks it in the captions on the video too. The caption blocks have the start of each word; the SRT file is the same.
- 5d8d2ca: The player page has a Transcript panel (#1180): the caption blocks of the chapters that the page has drawn, in order, each with its start time. The block that the captions show is marked, and a click on a block plays from its start. In the narrow and medium layouts the panel starts folded.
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
- a6383a0: Each file of a kit now has one name: its real path from the repository, after the links. A kit that is a link to a folder in the repository (a `file:` or workspace package, such as `"ay-kit": "file:./ay-kit"`) gives `ay-kit/brand/logo.svg`. `aula check`, `aula web` and `aula site` give the same name. Before, `aula site` wrote each file of such a kit two times, at `media/ay-kit/…` and at `media/node_modules/ay-kit/…`. Now it writes each file one time. The old `node_modules/<name>/…` URLs of the files of a linked kit in the repository change to the real paths. A package whose real folder is outside the repository keeps `node_modules/<name>/<path>`.
- 692d12f: The narration no longer cuts quiet sound at the start and at the end of a sentence. Before, aula cut each sentence at its first and last loud sound, so soft starts (such as "h", "f" and "s") and the fade of the last sound were lost. Now each sentence keeps 150 ms of the voice's audio before its first sound and 200 ms after its last sound. The fade-in and the fade-out are in these margins, so no sound of the speech changes. The pauses between sentences and between paragraphs stay the same: a pause is still the time from the last sound to the next first sound. Each cue now starts 150 ms before its first word.

  When the narration waits for a move, or plays an embed clip, before the first word of a sentence, the silence now comes before the quiet start of that sentence. Before, it could come between the quiet start and the word.

- 1784953: `aula check` of a series is faster. It checks all the videos at the same time, and each core of your computer makes cues. A cue that fails now fails only its video: the other videos give their results. The output is the same.
- 26d97eb: `aula check` with a voice other than aula-voice is faster. It times the cues of both voices at the same time. The output is the same.
- 772fe5f: A pick of a voice in the player no longer stops playback with no end. Before, after a pick, the player started only when 2 seconds of the speech of the next chapter were ready. When the chapter at the position had 60 seconds or more left, the build did not make the next chapter yet, so the player waited for it forever, with no error. Now a start after a pick uses the rule of every start: it plays when 2 seconds after the position are ready. Also, when the build stops with less than 2 seconds ready after its place while the player waits there, the player shows the error screen.

## 0.18.0

### Minor Changes

- e07e1ee: The web player is cross-origin isolated on each host (#933), so a narrator can use WebAssembly threads (`SharedArrayBuffer`).

  - `aula web` sends the headers `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Embedder-Policy: require-corp` and `Cross-Origin-Resource-Policy: same-origin` on each response. Its page is isolated on its first load.
  - `aula site` writes `isolation.js` beside `index.html`: a small service worker that adds the same headers on a static host, such as GitHub Pages. On the first visit, the page loads again one time. The weight file downloads one time.
  - When the page cannot be isolated (a hard reload, a private window of Firefox, a page in a frame of another site), the page loads one time and plays as before.
  - A page loads only files of its own origin. A chapter cannot name a URL: `m.Image`, `embed` and `asset` refuse it (`asset-path`).

- d09e696: Every folder has an `index.ts`. A group of videos is `defineSeries` (#1003).

  - Each command reads only `<folder>/index.ts`. With no `index.ts`, it stops: `no index.ts in <folder>: export default defineProject(...) or defineSeries(...)`. There is no folder scan, no order prefix and no section folder.
  - `defineSeries({ id, title, videos, recommendedNarrator?, theme?, card?, fonts?, lexicon? })` lists its videos and nested series in order. A video uses its own value of each optional field, else the value of the nearest series above it, as a whole value.
  - `defineProject`, `defineSeries({ id, title, videos })` and `defineChapter` need an `id`: lowercase letters and digits, in words joined by one `-`. It is the URL of a video, its name in `aula check` and in `--video`, and the chapter name (`double-the-side`, with no number; a chapter id is not `title`). The title is a display string only.
  - `preview`, `export`, `script` and `timeline` take `--video <id>` on a series.
  - `aula site --title` and `--voice` are removed: the title and the voice come from `index.ts`.
  - The web app shows the id of each video under its title.

  To migrate: add an `id` to each `defineProject` (its folder name without the number prefix keeps its URL) and to each `defineChapter`. A chapter name loses its `NN-` number: `01-double-the-side` is now `double-the-side`. Add an `index.ts` with `defineSeries({ id, title, videos })` that imports and lists the videos of a folder.

- 3530e71: The web player no longer opens a project zip, and the `aula bundle` command is gone: its zip had no other reader. To share a video, send the MP4 of `aula export`, or host a website made with `aula site`.
- 9235b45: The CLI has one worker pool (#938), and it makes the cues of a video in parallel on it (#935). The pool has one worker process for each CPU. It starts a worker when a task waits, and it stops its workers when the command ends.

  - `aula check`, `preview`, `timeline`, `script` and `export` give all the cues of the video to the pool at once. Each worker loads its own copy of the narrator (the same WebAssembly build as the browser), so each cue gives the same samples and word times as before, with any number of workers. Each worker holds its own copy of the model: about 35 MB of weights for aula-voice. A cue that fails stops the narration with its error, and stops the other cues.
  - The chapters of `preview` and `export` render as tasks on the same pool, in place of one new process for each chapter.
  - The projects of a playlist `aula check` are tasks on the same pool, in place of the check workers.

- 0602fdc: The 25 English voices of Phonon 31M (`phonon/<name>`, for example `phonon/maeve`) narrate next to aula-voice (#934).

  - `defineProject({ recommendedNarrator: "phonon/maeve" })` gives the voice of a run that gives none. `--voice` of `check`, `preview`, `script`, `timeline` and `export`, and the voice setting of the player ("Use recommended", "Force <voice>"), choose the voice of the run.
  - The player runs Phonon on a cross-origin isolated page, and loads it when it is needed, with a loading indicator and "Cancel". The first cue of a Phonon voice runs on Phonon's thread build. The build tag names the voice that plays.
  - A sentence of a `say` has at most 22 words: a longer one is the error `sentence-too-long` of `aula check`.
  - Phonon gives no word times: aula-voice gives them, through a time warp of the two sounds.

- 8ea35a2: Player: a new look (#987). The control bar has two rows: the seek bar, with a gap between the chapters, then the buttons. One settings menu holds the narrator and the captions (show and size). The Narrator row opens a dialog of the voices, in groups by accent, each with its name, its gender and its description. The colors pass WCAG 2.2 AA, and every control has a focus ring.
- 6d162e5: The engine loads in about 0.03 s, not 5 s, in Node, Firefox and Safari (no JSPI): jco's glue no longer throws once for each export while it loads.

  The worker pool of the CLI (#938) uses worker threads, and grows by need:

  - It starts one worker on the first task, and a new one only when more than 4 tasks wait for each ready worker. A small project runs on one worker: `aula timeline` of a small project takes about 1.2 s, not 11.5 s.
  - Its size is one worker for each physical core, and not more workers than the free memory holds.
  - A command that narrates starts one worker at once and loads its narrator.
  - The threads share the compiled engine: a second worker adds about 80 MB, not 320 MB.

- d06df15: `aula site --copy-assets` puts the voice files and the music stems that the projects use into the site, in `aula-assets/` (#958). The page loads them from the site, so the site works with no network to aula's hosts. The page still checks the SHA-256 of each file. With no `--copy-assets`, the page loads them from aula's hosts, as before.
- e5d216e: `aula web` serves the same structure as `aula site`: each video is at `/<video>/`, and back and forward move between videos. `?video=<name>` is gone. Media files are at `/media/<path>` (was `/files/<path>`).

### Patch Changes

- 520b954: The player keeps aula-voice's weight file and the stems of the music in the browser's Cache Storage, by their URL, after it checks their SHA-256. A new load, or a load after a deploy of the site, does not download them again (#961).
- fe92ade: Player: playback starts when 2 seconds of sound are ready, and it holds when fewer than 2 seconds are ready ahead of the position. The hold shows the loading indicator with its reason, and the sound fades out where it plays: it never plays up to a gap. A voice pick that still loads goes on in the next video that you choose.
- 1efa69f: Web app: it supports one list of browsers (Chrome and Edge 132, Firefox 134, Safari 18.2, and later). The build lowers the syntax to it and adds the polyfills that it needs, in the page and in its workers. The app no longer stops on Safari 27.2 with `Object is not disposable` (#1047).
- 14f2876: The web player runs its workers on the worker pool of the CLI (#939): the build, the frames and each cue of the narration are tasks on Web Workers, with the same pool core and the same cue task as `aula export`. The page compiles the engine one time for all its workers. A cue gives the same bytes in the player and in the CLI.
- 24f044a: Player: the error screen says what failed. Each step of a Phonon voice names the voice and the step (`phonon/zoey: runtime load failed: thread pool start failed: …`), and the screen shows each `cause` of the error, also for an error in a worker (#990). The screen also has a "Copy a bug report" button, and the same report in a closed "Bug report" block: the aula version, the page, the voice, the browser and the errors (#991).
- c6b6bb9: When the frames for ffmpeg fail (for example, a renderer error), ffmpeg stops too (`using`). Before, it waited on its open input in the worker (#963). The download of a voice file removes its temporary folder, and a run clears its project fonts, with `using` (#941).
- 14afdb0: The commands free their resources with `using` and `await using`. When an error stops a command, the command also removes its temporary folders and stops its bundler (#941).
- f5e91b7: The player's loading indicator says what the player waits for: "Building the video…", "Loading the voice <voice>… <n>%" (with "Cancel"), "Loading music… <done>/<total>", "Drawing chapter <n>…" or "Making the narration… <done>/<total> sentences". A build that fails during a wait shows its error there (#986).
- 2a39ed3: A narration text that is too long for the narrator is now an error at its place, not a crash of the engine (#944). The limit is 4 096 tokens (words and marks) in one paragraph, heading or title. `aula check`, `aula export`, `aula timeline` and the web player give the error `limit-narration-text` at the line of the paragraph, with its longest `say`, a quote of its start, its length, the limit and the fix: split the paragraph into shorter ones. Many short texts in one call (more than 512 words of one paragraph, read one at a time) no longer crash the engine.
- 35285f7: Voices: one table, `NARRATORS`, keyed by the voice id (`"aula-voice"`, `"phonon/hugh"`), holds the facts of each voice: its engine, its language, its name, its gender and its description (#1040). The ids do not change. The player's dialog of the voices groups the voices by the language of this table. The kept narrator setting of the player (`aula.narrator`) changes from `{ _tag: "picked", engine, language, voice }` to `{ _tag: "picked", narrator: "phonon/hugh" }`. The player ignores a kept id that is not in the table, and the key stays. A setting of the old shape is ignored too, so the player uses the recommended voice until you pick a voice again.
- e1b954f: Player: after a pick of a voice, playback starts when the new voice has the chapter of the place and the start of the next chapter. Before, a pick in the title card could start, play the rest of the title card, and wait again for the speech of chapter 1.
- d82ffae: The worker pool and the run of a chapter close with `await using` and `using`. When an error stops a command, the command also stops its workers (#941).
- f76a441: The scene stores each animation one time, and the sampler computes each frame from it (#901, step 3). A move, a scale, a fade, a change of colour and a morph of one outline into another are stored as segments with their clocks, not as a key for each frame. A built-in rate function is stored by its name; a rate function of a chapter is stored as a table of its values. Long morphs of many lines and grids of many dots now render in a few seconds and in less memory.
- e18c388: The scene stores `Create`, `Uncreate`, `Write`, `Unwrite`, `DrawBorderThenFill`, `ShowPassingFlash`, `Circumscribe`, `Flash` and `MoveAlongPath` one time, and the sampler computes each frame from them (#901, step 4). A long `Create` of a large curve, and a `Write` or a morph of a long text, now render in a few seconds and in less memory. A text that morphs into a text whose letters have fewer contours is stored as a morph, not as a look for each frame.

  An `alwaysRedraw` keeps its objects from frame to frame, and frees the objects that its function made after each frame (#901, step 5). A long `alwaysRedraw` of a large curve now ends with the error of the recording limit in a few seconds, and does not fill the memory. An object that the function of `alwaysRedraw` made is for one frame only: a later use of it is an error. `become` with an object of the same shape keeps the members of the object, as in Manim.

  A scene with many objects that stay on screen for a long chapter is much smaller: the index of the layers of each frame no longer grows with the length of each layer. A scene file of an older version does not load: render the chapter again.

- f9c8ac0: The engine frees the memory of a chapter when the chapter ends. `renderChapter`, `readChapter` and `checkChapter` drop the chapter and free the objects that it made, also after an error. So `aula export` and `aula web` render many chapters in one process in the memory of one chapter. A chapter that uses an object of an earlier chapter gets a clear error: make the objects of a chapter in its rows function. In a chapter, the recording writes the layer of an object when the object leaves the stage, and frees its frames (#901).

  A frame now costs the objects that change on it, not all the objects on the stage. A chapter with many plays of one object among many renders in linear time: 1 000 words that each change colour take 2 s, not more than 180 s. `aula check` compares a text again only when it or the text or shape next to it changed.

- a0d00b3: A render task frees the scene of its chapter with `using`. The sampler of a scene has `[Symbol.dispose]`, so `using` frees it, also after an error (#941).
- 9775b64: The player keeps the screen awake while a video plays (#931). The player draws on a canvas and plays its sound with Web Audio, so the system did not know that a video played: it dimmed the screen, locked it or started the screen saver. Now the page holds a screen wake lock (the Screen Wake Lock API) while you want playback, in `aula web`, in a site of `aula site` and in a site in an `iframe` (the `iframe` needs `allow="screen-wake-lock"` when it is of another origin). A pause, the end of the video and an error release it. When the page is visible again and the video still plays, the page takes a new lock. A browser with no API, or one that refuses the lock, plays as before, with no error.
- f7d8aa6: Player: the seek bar shows the parts of the video that are ready (a lighter fill), and moving stripes on the part that the build makes now. A seek into a ready part plays at once. The tooltip of the bar gives the time and the state of a place ("Ready", the step of the build, or "Not made yet"), and the text of the slider says how far the ready sound goes from the position.
- 0f151a1: Player: each row of the settings menu is one line. The Narrator row shows "Auto · <name>" for "Use recommended" and the name alone for a voice that you picked, as the Captions row shows "On · Medium". The menu is as wide as its longest row, up to a maximum; a value that is too long ends with "…", and its full text is the name and the tooltip of the row. In the dialog of the voices, the name of each voice stays on one line.
- a279e9d: Player: the id under the title of each video in the list is the description of its button (`aria-describedby`). The name of the button stays its number and its title.
- 2045add: The player makes the video on demand (#1033). While less than 20 s after the position are ready, the build has one speech in work for each worker of the voice. From 20 s to 60 s, it has one. Then it stops, also while the video is paused. It keeps the chapters from 30 s before the position to 60 s after it, and drops the drawing and the audio of the others. The page asks the narrator only for speeches: the clock of a cue is its speech for every voice, and the build measures no chapter outside the window.
- 18a0900: Player: a pick of a voice is one wait. The sound of the old voice stops at once, and the player waits at its place until the new voice speaks there; then playback goes on. Before, it played a bit of the old voice between two waits. The indicator names each step: "Loading the voice Hugh… n%", then "Starting the voice Hugh…" (the model loads), then the drawing and the speech. It no longer stays at "100%". The indicator and the toast show the name of the voice, not its id. A Phonon voice picked on the page of a video in `aula web` or in `aula site --copy-assets` loads its files from the site root again (it got HTTP 404).
- 7489a48: Player: after a pick of a voice, playback goes on when 1 second of the new voice's speech after the place is ready. A pick in a silence (a title card) no longer plays the silence and then waits a second time. With a Phonon voice, the wait for a chapter says "Making the speech of chapter N… k/n cues" while the narrator makes the speech of its cues (their clocks), and "Drawing chapter N…" only for the drawing itself.
- d370f42: Player: the loading indicator shows in the middle of the stage again: the stage's CSS put it above the picture, out of view, so a seek or a change of voice showed a black or frozen stage with no reason. After a change of voice, each chapter keeps the picture of the old voice, with no sound, until the new voice draws it: the player waits, and the indicator says "Drawing chapter <n>…".
- ff65e61: `aula web`: a missing file (under `/assets/`, `/media/` or `/aula-assets/`, or with a file extension) is a 404 again, not the page.
- 11ffcf3: `aula web` serves the files that `aula site` writes, made by one function (#999). Each video page of `aula web` has the title and the Open Graph tags of the video, and the page title follows the video that you choose, in `aula web` and on a site. `aula web` serves only the media files of the site (clips, pictures, fonts and the files of kits), and answers a path that is not a file of the site with 404. The page of a site gets `bundle.json` as `{ "_tag": "Right", "right": … }`, with the site's title.

## 0.17.0

### Minor Changes

- eab0799: The engine has five hard limits. A scene over one of them gets a clear error at the call, with the fix, and not a wasm trap: groups nested more than 500 levels deep, animations nested more than 100 levels deep, an object with more than 100 000 curves, a move that shows more than 20 000 shapes at one time, and a chapter whose recording is more than 1 GiB. Refer to the limits in `reference/api.md`.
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

- 8069941: `aula site` gives each video its own URL (#904). It writes `<out>/<video>/index.html` for each video, where `<video>` is the name of the project. The page opens that video, ready to play. A click on a video in the list changes the URL of the page, and the back and forward buttons of the browser move between the list and the videos. Each video page has its own title and Open Graph tags (`og:title`, and `og:description` from the first paragraph of the video), so a link in a chat shows the name of the video. A name that is not a video shows the list.

### Patch Changes

- 698f067: The page of `aula site` no longer opens a project zip from a link (`?src=<URL of the zip>`). It ran code from any URL in the page, and nobody used it. To open a zip, click **Open a .zip file** or drop the zip on the page.
- 86eb75e: A transform of many objects into a path of many points no longer stops `aula preview` with a wasm trap (#861). The scene stores a straight morph as its two end outlines and one number for each frame, and the sampler of the web player and the export makes the outline of each frame. A move of 301 lines into a polyline of 600 points over 6 seconds needed 9.4 GB in the recorder and a scene of 1.1 GB; it now needs about 110 MB and a scene of 11 MB, and a longer move needs about the same. The pictures do not change. The scene format is version 2: the engine and the player of one release agree.
- 7167c2e: `aula timeline` prints the camera mode of each chapter in a `Camera:` line under its `Metaphor:` line, and `timeline --json` gives it as `camera` for each chapter. `moves.md` of `aula preview` has the same line. The text review (REVIEW.md 3.7) can now check the camera of each chapter against its metaphor from the output of `aula timeline`.

## 0.16.0

### Minor Changes

- 02b67f3: `aula export` encodes the audio as AAC-LC at 48 kHz, 256 kb/s, mono (#855). Before, it was AAC at 24 kHz and 128 kb/s, from 16-bit samples. The narration now goes to `ffmpeg` as 32-bit float samples, with no clipping and no rounding, and `ffmpeg` resamples it once to 48 kHz with a long filter. The sound of an `embed` clip is mixed at 48 kHz, so it keeps its sound above 12 kHz.
- 48dcd27: `aula export` puts the captions into the MP4 as a subtitle track (#846): codec `mov_text`, the language of the narration (`en-GB`, as the ISO 639-2 code `eng`), and the `default` flag. The cues are the same as the captions of the web player. `export` does not write `<file>.srt` next to the MP4 now. To get an SRT file, give its path with the new option `--srt <file.srt>`. The path must end with `.srt`.

### Patch Changes

- 51b4815: The narrator uses aula-voice 0.2.12. Its head makes breath and /s/ from a noise in time: sample n of the noise is a hash of n (aula-voice issue #146). Before, it used a fixed table of phases that repeated every 256 frames, and the output of that table was quieter than the model asked for. The first narration downloads the new model (approximately 34 MB). The audio changes; the word times can change too.
- a9c9fbd: The narrator uses aula-voice 0.2.13. It is the same model as 0.2.12 (arm 38), trained to step 100,000 in place of step 50,000. Only the weights change: the settings and the engine stay the same. The first narration downloads the new model (approximately 34 MB). The audio changes; the word times can change too.
- 60941eb: The camera mode `"drift"` moves 0.11 units to each side (was 0.25), in the same 64 s. Its speed is now that of `"push-in"`: at most 0.011 units a second (1.5 px a second at 1080p). Each mode moves the content, on average, at most 0.0115 units a second: a pan moves every point, a zoom moves the edges most. The safe area does not change, so `aula check` gives the same findings.
- 9851d4a: The narrator engine makes only the aperiodic noise in time of aula-voice v0.2.12. It no longer has the fixed noise table of the releases before v0.2.12, so the audio of those models would be wrong. The engine ignores the key `aperiodic_noise` of the model's `config.json`: v0.2.12 has it, and later exports of aula-voice do not. The audio of v0.2.12 does not change.
- 72ba831: The web player plays all its sound through one AudioWorklet (#851). The page sends the mixed audio of each chapter and the end of the ready part to the worklet, and the worklet plays the samples. The page schedules no start or stop of a sound, so no race between the page and the audio thread can make a click. A pause, a play, a seek and a jump to a chapter are a fall and a rise of one gain in the worklet. The worklet never plays a sample at or after the end of the ready part, and it falls to silence exactly there when the narrator is late. The picture, the captions and the time follow the samples that the worklet played. So the sound has no step in Firefox when the player pauses or jumps to a chapter (#849). Firefox moves the clock of the audio in steps of about 11 ms, and before, a stop that the page scheduled near the clock could start late.
- 4a9a410: The web player: during the fall of the sound before it plays from a different place, the time shows the new place, not the old place.

## 0.15.4

## 0.15.3

### Patch Changes

- 6d3dd1e: The web player has no clicks in the sound. The sound is the clock of the video: the picture, the caption and the time follow the audio that the speaker plays, and a late frame skips to it. A chapter plays as one timeline of blocks: when a cue is spoken, the new speech continues the scheduled audio at its first sample, with no cross-fade over the audio that plays. The audio context plays at the rate of the mix (24 kHz) with the "playback" latency, so a busy page does not make a gap.
- dae2e0e: The narrator uses aula-voice 0.2.10. It is the same model as 0.2.9, trained on for more steps (100,000 in place of 20,000) of its last fine-tune on Kokoro audio made at its own pitch. The settings are the same, so the engine does not change. The first narration downloads the new model (approximately 21 MB). The word times and the audio change a little.
- 3e0ddb2: The narrator uses aula-voice 0.2.11. It is 0.2.10 trained on for 100,000 more steps with a soft edge on its harmonic source: the harmonics above 2.5 kHz do not stop at once, but fall to zero at 5 kHz. The engine makes the same soft edge, and it checks the new setting `source_fade` of the model's `config.json`. The first narration downloads the new model (approximately 34 MB). The word times and the audio change.
- b571496: The build of the web app keeps the state of its loop in one place: one state (loading, working, settling, idle, failed, halted) and one function that changes it. A seek while the build waits for a speech now starts the build again in the new place. Before, a seek at that moment was lost: the chapter at the new place was not drawn, and the loading indicator stayed until the next seek.
- fa45fab: `aula check` on a playlist keeps the state of each check worker in one place: one state (warming, idle, running, retiring, dead) and one function that changes it (#807). A worker that cannot start (for example, no network on the first run, so the weights do not download) now stops the check with one clear error: "the check worker did not start", with its exit code and its last lines of stderr. Before, the pool started new workers with no limit, and the check did not end. When the check stops during a job, the pool stops every worker and starts no new one.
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
- 45e86fa: Use one chapter slug from run.ts when a load error names another chapter.
- b3e1660: The narrator clock builds each cue's phonemes once and returns that value. The notes of `aula check` take it. There is no process-wide G2P store.
- d02a014: `aula check` on a playlist runs project checks at the same time. The limit is the CPU count (`env.parallelism`). Results stay in playlist order. Progress lines and the summary on stderr stay the same.
- d8bd624: `aula check` on a playlist folder prints progress on stderr: one line `checking N/M <folder>` before each project, and the same count for drafts that it skips. At the end it prints how many projects passed, failed and were skipped, and the total time. A single-project run does not change. `--json` on stdout stays valid.
- 431d242: `aula check` calls the text rules once per chapter. It does not phonemize a cue before the narrator clock. It builds the unclear-word lists once with the clock and passes that value to the notes.
- 44408c5: The Rust engine owns smooth curves and curve insert.
  `setPointsSmoothly` and the TypeScript curve helpers call the engine.
  The public Manim call `m.bezier` stays in TypeScript.
- f477c2f: The engine gives the time of each say and each embed for `aula script`. The TypeScript copy of the clock is gone.
- 435777c: Make the English part-of-speech tagger in the engine faster. Phonemes stay the same.
- 3a71152: When many spoken lines change after the pictures exist, run the picture review again.
  A clean `aula check` is not enough after a large rewrite of the words.
- 3a71152: `aula check` warns when a chapter has too few picture changes: more than two spoken lines for each picture, two or more spoken lines with no new picture, or a multi-line still hold that is long in speech.
- 19c41e5: When `aula web` opens a project name that is not in the playlist (a draft that was skipped, a rename, a removal, or an empty playlist), the page shows "This video is not in the playlist" and keeps running. It does not crash.

## 0.13.0

### Minor Changes

- 63f4123: **Breaking:** every command except `tokens` needs a `<folder>` argument. There is no cwd default. Old calls that omit the folder fail. Pass `.` for the current folder.

  `preview`, `export`, `bundle`, `script` and `timeline` use the same repository resolver as `check`, `web` and `site`. They accept `--include-drafts`. After filtering, they need exactly one project.

  `<chapter>` is only a chapter id. The value `title` is not a chapter argument. The title card is the first scene of the video. It is not a chapter and it has no chapter id. A `check` or `preview` of the whole project includes the title card.

### Patch Changes

- 5d09ee2: Bare `aula` (no arguments) prints USAGE on stdout and exits 0, the same as `aula help` / `-h` / `--help`, instead of throwing USAGE as an error with a stack trace (#663).
- 009c6dc: `aula check`, `aula web` and `aula site` find the projects in the repository folder. A project folder gives one project. A playlist folder gives the projects in its subfolders. These commands do not check a project with `draft: true` unless you pass `--include-drafts`. For each draft that they skip, they print `skipping <folder> because it is a draft (pass --include-drafts to check it)`. You can run `aula check` on a playlist folder. You do not need a shell loop. If every project is a draft, `aula check` exits with code 0.
- 4a8ff30: `export` and `bundle` now parse their file paths with one shared function. A path with the wrong ending always shows a clean `wrongArgument` error. It no longer throws a plain `Error` with a stack trace.
- 6bc9e13: Remove the heavy lock from the CLI.
  Commands do not wait for `~/.cache/aula/heavy.lock`.
  Add `check` and `script` to the timing command lists in the CLI README and in the documents.
- 8ae06e3: Rewrite the title and chapter help text in Simplified Technical English.

## 0.12.0

### Minor Changes

- d89e44a: Draft projects: `defineProject({ draft: true })` marks a work-in-progress video in a playlist folder. `aula web` and `aula site` leave it out of the project list, and a check over every project of a folder skips it. A command that names the draft folder still runs on it.

### Patch Changes

- 89d2495: When `aula web` / `aula site` finds no project in the opened folder, the error tells you to run from a project or playlist folder, or pass the folder argument (with an example command).
- ba7d4b8: `aula web` / `aula site` take a project or playlist folder as the repository (cwd by default, or the folder argument). There is no project-list config and no kit-vs-project discovery: point the command at that folder, not at a monorepo root that also holds kits (#656).
- 6a319e1: `aula web` accepts `--host H` (default `127.0.0.1`) so the server can listen on all interfaces with `--host 0.0.0.0`. When binding `0.0.0.0` or `::`, the printed URL uses loopback and notes the bind address (#651).

## 0.11.0

### Minor Changes

- 7a194eb: Export `loadEngine` and ship `@beff/aula/vitest` (a Vitest `setupFiles` entry that awaits it) so kit tests can construct Mobjects. Kits.md documents the setup, why it is needed (async wasm load, sync Mobject constructors, no teardown), and the manual `loadEngine` fallback. Paragraph-check tests still use `aula check --json` (the CLI loads the engine).

### Patch Changes

- 5c17b85: Web app: show a small footer with the build's `aula` and `aula-voice` versions (`aula vX.Y.Z · aula-voice vA.B.C`), injected at build time (#647).

## 0.10.0

### Minor Changes

- 5b770e8: Each finding of `aula check --json` has a stable `code`. Kit findings (`Finding`, `s.warn`) give their own `code`. Assert on `code` in tests, never on `message`.

## 0.9.0

### Minor Changes

- 4fe4f85: Publish only the authoring API. `@beff/aula` has one entry, `.`: `m`, `defineProject`, `defineChapter`, `paragraph`, `say`, `show`, `pronounce`, `embed`, and the types of their arguments. Remove `./run`, `./text` and `./errors`. `@beff/aula-method` exports only `paragraph` and its argument types.

  Delete any engine setup file (`loadEngine` / `initG2p` / `loadTex`). Kit tests use `aula check --json`. The CLI inlines the engine so it no longer depends on the project's `@beff/aula` version. Test a lexicon reading with `aula check --json` (its notes), not `phonemize`.

### Patch Changes

- 0851224: The narrator uses aula-voice 0.2.4. It is the same model as 0.2.2, trained to step 250,000 instead of 150,000. The spectrum of the speech is cleaner: the mel loss goes from 0.2046 to 0.1921, and the STFT loss goes from 0.6538 to 0.6308. The first narration downloads the new model (approximately 21 MB). The word times change: the speech is a little faster.
- c31673b: The narrator weight file uses a content-hashed name (`aula-voice-<hash>.avw`) in `aula site`, `aula web` and the page's early fetch, so the browser's HTTP cache cannot keep an old model after a deploy (#623).
- 796d1bf: Web app: declare an empty favicon in `index.html` so browsers stop requesting `/favicon.ico` (404 on GitHub Pages) (#626).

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

### Minor Changes

- 245d322: The narrator uses aula-voice 0.2.0 (run 6, arm 23, `convnext-src` head at step 50,000) on float32 weights. The model learned durations on each token's own sound (aula-voice#81), so aula drops the one-token shift and `FIRST` of #530. Each call still ends 200 ms after its last sound: the last pad holds the silence after the call. Fixes #531. The first narration downloads the new model (approximately 36 MB) into `~/.cache/aula/models/aula-voice/v0.2.0/`. The word times change.

### Patch Changes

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

### Minor Changes

- 1320de9: Prebuild one canonical workspace bundle (`bundle.json`) in `aula site` and `aula web`, remove raw folder opening ("Open a folder") from the Pages web app, and lazy-load `esbuild-wasm` in the browser only when opening `.zip` bundles (issue #592).

### Patch Changes

- bbf6d9f: The web app starts to download the narrator model (aula-voice, 34 MB) at the first byte of `index.html`, in parallel with esbuild and the engine, and not after the engine loads. The splash shows the download from the start.
- 311af98: `aula web` plays the clips and pictures of `embed` rows when it serves a parent folder of projects (`aula web examples`, or a playlist folder). The page asked for `samples/a.wav` at the root of the served folder, and not at `<project folder>/samples/a.wav`, so the video went on in silence.
  - @beff/aula@0.7.0

## 0.6.2

### Patch Changes

- c26436f: The web app sends its first request to the narrator sooner. The build runs the script of a project once, and reads the files of a chapter (its `m.Image` pictures) just before it draws that chapter, not for every chapter before the first request.
- 0f7d26e: The web app (`aula web` and the Pages site) shows a loading splash from the first byte of `index.html`, before the script bundle, with the stage of the engine, the list of videos and the narrator download, until the first picture shows.
- 4187f0e: `aula preview` and `aula timeline` with chapter names now time only the requested chapters instead of every chapter of the project, hold the heavy lock across the narrator clock and the frame draws in `preview`, and write model cache files through unique temporary folders so parallel animators do not fail when another chapter does not load or when the model cache initializes concurrently (issue #581). `aula check` reports an empty or unpronounceable title, heading or paragraph at its source line, narration errors name the cue text and chapter instead of `"the model gave no phoneme timings"`, and a module import error in another chapter says `stopped by an error in <chapter>: …`.
- Updated dependencies [4187f0e]
  - @beff/aula@0.6.2

## 0.6.1

### Patch Changes

- b54bfec: Speed up `aula site` cold loads by precomputing the sidebar video list in `tree.json`, caching `siteTree` downloads in memory, showing a `Loading videos…` status while listing, and deferring the `aula-voice` narrator worker start until the first project and engine load completes.
- 5d7bd89: `config` and `configs` are in aula's pronunciation lexicon, and the G2P reads the past tense of a dictionary word with a doubled consonant (`capped`, `planned`, `dropped`) or with `-ied` (`carried`, `applied`) from its stem. `aula check` no longer gives a "no dictionary has it" note for these words (issue #575).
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

- 2019c4a: `m.Text` draws the IPA letters of Kokoro and misaki (`ʃ ɹ ɛ ɒ` and the others), the Greek letters and the arrows `↓ → ↗ ↘` with a fallback face, a subset of Noto Sans, where it drew empty boxes. `aula check` warns for a character that no font of aula has, as `no glyph for "日" (a box is drawn)`.
- 0e9ef36: In the web app, a seek or an edit starts the build at the cue where the player is. Before, the build read the video second on its own timeline, which differs from the page's for a short time after a chapter is drawn, so it could start at another cue and play the sound late.
- 75cb017: The web app no longer clicks for one sample when resuming playback in the middle of a word: each voice's gain now starts at 0 instead of the default 1, so a start time that rounds down for the buffer source and up for `setValueAtTime(0, when)` does not leak a full-level sample.
- Updated dependencies [2019c4a]
  - @beff/aula@0.4.3

## 0.4.2

### Patch Changes

- 885c5fe: The narrator's audio of each model call ends 200 ms after its last sound. Before, it ended at the last pad token, about 0.75 s after the last sound, so each call ended with about 0.55 s more silence than it needs. aula-voice's token lengths are one token late: the frames of the last sound's token, of the final mark and of the last pad are silent. Now a call of a cue is about 0.55 s shorter, and the words after it start earlier by the same time. The word times inside a call do not change. Refer to issue #531.
  - @beff/aula@0.4.2

## 0.4.1

### Patch Changes

- df70886: The word times of the narrator are about 45 ms earlier, and the last word of a call ends at its last sound. aula-voice's token lengths are one token late against its audio, as Kokoro's are: the frames of a token hold the sound of the next token. Before, each word started about 45 ms late, and the last word of a call ended about 0.55 s late (in the pause after it). Now each phoneme gets the frames of the token before it, and the first phoneme starts 3 frames before the first pad ends. A forced aligner (MMS_FA) on 200 clips gives a median start error of -2 ms and a median end error of +5 ms (before: +43 ms and +45 ms). The audio does not change. Refer to aula-voice issue #70.
- Updated dependencies [58f8ec5]
  - @beff/aula@0.4.1

## 0.4.0

### Minor Changes

- 9018a3d: The narrator speaks the title and the headings at the normal speed, as it speaks the paragraphs (#527). Before, they were at speed 0.9, and a short cue, such as a heading, had a quiet extra vowel at its end ("A bank in two columnsE"). The narration of the title and of each heading is now shorter, so the word times, the timeline and the length of each video change a little. No API has a speed now: in `@beff/aula/text`, a script cue (`ScriptCue`) has no `speed`, and in `@beff/aula/run`, the options of the `tts` model (`speak`, `durations` and `encode`) have no `speed`. The engine always gives the model speed 1.

### Patch Changes

- aae7e05: The web app plays the video of a zip that it opens. Before, the browser did not start the sound when the zip opened out of a click (after a drop, or after the file picker in Safari), and a click on play did not start it either. Now each click on the page starts the sound. After a drop with no click before it, one click on play starts the video.
- Updated dependencies [9018a3d]
  - @beff/aula@0.4.0

## 0.3.1

### Patch Changes

- 4fbb475: The narrator uses aula-voice 0.1.3: run 1 at step 300,000 (stage 3, the end of run 1), in place of 0.1.2 (step 200,000). On the validation set, the mel L1 is 4.8% lower, the STFT loss is 3.6% lower, and the pitch error is 5.2% lower. The first narration downloads the new model (approximately 34 MB) into `~/.cache/aula/models/aula-voice/v0.1.3/`. The word times change a little.
- 1b82791: The web app draws each chapter from the narrator's clock and makes the sound one cue at a time, from the position. A seek into a chapter that is not built plays in about 2 seconds, not after the narration of the whole chapter. After an edit, the web app narrates only the cues that changed: an edit of a picture asks the narrator for nothing.
- 72bbda9: `aula web` and the Pages site open with the first video ready and paused. A click on a video acts at once. Each click loads the projects one time.
- 877bb7b: `aula web`: the page shows no buffering. The seek bar shows only the played part, not the parts that are ready. The chapter list shows all chapters the same: no grey chapters. The player keeps one rule: playback starts, and starts again after a seek, when 1 s after the position is ready (or the rest of the video, when less is left). The build state has no `ready` spans and no `complete` flag on the chapters.
- 877bb7b: `aula web`: the page has no status line. The loads and the build are fast, so the line only flashed. The workers write the load times to the browser console (`aula: narrator model loaded in 1.2 s`, `aula: esbuild loaded in 0.3 s`). A real failure still shows the error.
- Updated dependencies [4fbb475]
  - @beff/aula@0.3.1

## 0.3.0

### Minor Changes

- 48f5ad3: The `title` of `defineProject` and the `heading` of `defineChapter` take a plain string or a `say`, so a word there can have `pronounce` (#499). A plain string is the usual form. The cards show the written text, and the narrator speaks the reading. `aula check` gives the errors of a `pronounce` of the title or of a heading at the line of its `say`. `say` returns the new type `SayRow`, and `checkTitle` gives the problems of the title. The method skill says when to use a `say` in a title or a heading.
- ecfa62a: `aula check` prints a note for each word of the narration whose reading is not clear. A word is unknown when no dictionary has it, so eSpeak NG guesses its phonemes (`Lottie`, `Kolmogorov`, `rateFunc`). A word is ambiguous when the context decides its reading and aula's lexicon gives it one reading (`sin`, `cos`, `GB` alone, `*` alone, a time such as `3:00`). A note is one line with the reading that the narrator uses now, the number of uses and the place of the first use. It is not an error or a warning: the counts and the exit code do not change. A word that `pronounce` or the project lexicon decides has no note. `aula check --json` prints the counts, the findings and the notes as one JSON object. `unclearWords` of `@beff/aula/text` gives the words of one text.

### Patch Changes

- d8d0407: `aula web`: the entry chunks of the web app are in a folder of the build, `assets/<id>/` (`index.js`, `build-worker.js`, `aula.js`, `aula-method.js`). `<id>` is a hash of the build's files. The server also serves `/assets/<folder>/<file>`. Now `index.html` is the only file of the app with a fixed name, so a browser never mixes an old file from its cache with the files of a new build. The Pages site gets the same layout, and a page from the browser's cache reloads itself one time after a deploy.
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
- 712bac0: After an edit in `aula web`, the page narrates again from the chapter that plays. Before, it started at the chapter of the last seek, or at the start of the video when there was no seek.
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

- 08f5f7d: aula has one narrator, aula-voice, so the code for many narrators is removed. The status line of the web app is simpler: on first use it shows the download of the narrator ("downloading the narrator, 12 of 34 MB"), then the cue that it speaks. The numbered start steps and "(longer than usual)" are removed.

  The engine draws a chapter only on its full narration: a cue for the heading and for each paragraph. `renderChapter` with fewer cues than the text, and `chapterNarration` with fewer speeches than cues, are errors now. Before, they drew the chapter up to the narrated end (a prefix). The web app does not use this since it adds each chapter only when all its cues are narrated.

- 25d4e87: `aula web` narrates in the browser, as the GitHub Pages site does: aula-voice in a worker of the page. The page gets the weight file from the server (`GET /models/aula-voice.avw`), which serves the file of the CLI's model cache (`~/.cache/aula/models/aula-voice/`). On first use the server downloads aula-voice's release v0.1.1, checks the SHA-256 of each file and makes the weight file. The server does only file work now: the routes `POST /speak` and `POST /time` are removed. The other commands (`preview`, `timeline`, `export`) still narrate or time in Node.
- 3d2b262: The web app has no buffering now. The narrator is much faster than playback, so the page adds each chapter to the video one time, when all its cues are narrated. Playback starts, and starts again after a seek, when 1 second is ready after the position. After that it does not wait. The spinner and the `waiting` playback state are removed. If the narration is late (this is not expected), playback stops at the end of the chapters that are ready, and starts again when the next chapter is ready.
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

- 6a79678: The narrator is aula-voice, in the CLI and in the web app. aula-voice is Kokoro v1.0's British English female voice `bf_emma`, distilled into a small model (approximately 8.4 million parameters) that gives a duration for each token. It runs on aula's engine (aula-tts, in the engine's WebAssembly component), with misaki's British G2P as its text front end. The narration needs only Node: no Python and no native code.

  - The model is the release v0.1.1 of aula-voice, pinned by URL, size and SHA-256. The npm package has no model file. The first command that narrates or times a video downloads the model (approximately 34 MB) into `~/.cache/aula/models/aula-voice/`, checks the SHA-256 of each file, and makes the engine's weight file. `aula web` serves the weight file from this cache. The GitHub Pages build puts it in the site. The model card of the release has the licenses of the model and of its training data, and the attribution.
  - The word times come from the model's own durations. `preview` and `timeline` use these durations as their clock, with no audio. The CLI and the browser run the same model call, so they give the same word times.
  - A cue is spoken in calls of at most 250 tokens (about 15 seconds), cut at its sentences first.
  - The model has no noise input: the same text gives the same audio on every run.

- 6a79678: `aula check <folder> [<chapter> ...]` runs every check that draws no frames. It needs no narration. Errors make the exit code 1. Warnings do not change it.

  - The text rules of the engine: for example, a `show` must come after the first `say` of its paragraph.
  - The picture checks of the engine, after each play: text that overlaps text, an arrow that crosses text, text that is too small or out of the frame, a text that leaves too soon, and two animations of one play that change the same object.
  - The paragraph checks of the kit run one time, with what was on screen at each instant (`p.screen`). A check can ask if a path is a file (`chapter.exists`).
  - A chapter that does not load is an error of that chapter. `check` still checks the other chapters.
  - With chapter names, `check` prints only the findings of those chapters, and one line with the count of the others.

- 6a79678: The `aula` command. Each command takes the path of a project folder:

  - `check <folder> [<chapter> ...]`: every check that draws no frames.
  - `preview <folder> <out> [<chapter>[:<line>] ...]`: PNG pictures for review. For each chapter: `moves.md`, a still at the end of each move, a motion still each 0.5 seconds, and contact sheets. It prints the narration waits.
  - `export <folder> <file.mp4>`: the video as one MP4 file (H.264 and AAC, 1280 × 720, 30 fps). It runs `check` first, and an error or an open move stops it. It narrates in the same run. It needs `ffmpeg` on the `PATH`.
  - `web [<folder>] [--port N]`: the web app.
  - `bundle <folder> <file.zip>`: the project zip.
  - `script <folder>` and `timeline <folder> [<chapter> ...]`: the narration text, and each paragraph with its notes, its `say` rows and its moves.
  - `tokens`: Kokoro v1.0's token ids of texts on stdin, for the training data of the aula-voice narrator.

  aula keeps no narration on disk. The model files are in `~/.cache/aula/models/`. Narration and frame draws hold the heavy lock (`~/.cache/aula/heavy.lock`), so one heavy job runs on the machine at a time. Command output has no times, so two runs print the same text. A closed output pipe (`aula preview … | head -1`) does not stop a command.

- 6a79678: `aula bundle <folder> <file.zip>` writes the project zip: the project folder at the root of the zip, and `node_modules/<name>/` for each package that the project imports, such as its kit. The web app opens the zip as it opens a folder. Send the zip when the receiver must edit the video. `bundle` stops when the project imports a file that is outside its folder and in no package.
- 6a79678: The web app builds and plays the videos in the browser. It has two builds:

  - `aula web [<folder>]` shows each subfolder that has `index.ts`, and the folder itself. It reloads when a file changes, also a linked kit, and keeps the playback position. It also serves the narration API.
  - The GitHub Pages build opens a folder on your computer, a project zip, or a zip from a link (`?src=<URL>`).

  The narrator starts to load when the page opens. The status line names each step, with numbers: for example "Narrating chapter 1 of 9: downloading the narrator, 12 of 33 MB", then "cue 3 of 14". A step that does not change for 30 seconds gets "(longer than usual)".

  Playback starts after a few seconds of narration, and the player waits where the narration is not ready yet, as a video that buffers. An error stops the playback, and an error screen shows the message, its `file:line:col` and the stack.

### Patch Changes

- Updated dependencies [6a79678]
- Updated dependencies [6a79678]
- Updated dependencies [6a79678]
- Updated dependencies [6a79678]
- Updated dependencies [6a79678]
  - @beff/aula@0.1.0
