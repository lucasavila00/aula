# Narration

The narration is the clock of the chapters. aula speaks each text in its engine, in the command and in the browser.

## Voices

A voice id is `<family>/<speaker>`: the family of its model and the speaker. A voice has the same id in the browser, in `aula export` and on aula-cloud.

| Voice | Model | Language | License |
| --- | --- | --- | --- |
| `aula/george` (the default for en) | [aula-voice](https://github.com/lucasavila00/aula-voice) | en | Apache-2.0 |
| `aula/dora-pt` (the default for pt-BR) | [aula-voice](https://github.com/lucasavila00/aula-voice) | pt-BR | Apache-2.0 |
| `aula/jorge` (the default for es) | [aula-voice](https://github.com/lucasavila00/aula-voice) | es | Apache-2.0 |
| `<family>/<speaker>` | A voice of an aula-cloud install. The MCP tool `voices` of the install lists its voices. | That of the install | Ask the person who runs the install |

- aula speaks the default voice of each language, in the browser and on your computer. aula-cloud makes the speech of each other voice. `aula export` and `aula build --prebuilt` speak such a voice only with [`--speech-server <url>`](./cli.md#a-voice-that-is-not-of-aula), and the page of a plain `aula build` speaks with the default voice.
- `theme.narration.narrator` is the initial narrator. It defaults to the voice of the language. On aula-cloud and on a site of `aula build --prebuilt`, it must be one of the prebuilt voices, and a viewer can select another one of them.
- `theme.narration.prebuiltVoices` lists the prebuilt voices: their final sound, with the music, is made before playback, by aula-cloud or by [`aula build --prebuilt`](./cli.md#build). It defaults to the initial narrator alone. A list without that narrator gives `narrator-not-prebuilt`.
- Each field comes from the video, then its playlist, then the theme of `aula.json`. A host can override both for a built site.
- A voice keeps its id when its model changes. An `aula/…` id that is not in the table is the error `voice-unknown`, and so is an id with another form than `<family>/<speaker>`.
- To hear a voice, use [`aula speak`](./cli.md#speak).
- `check`, `timeline` and `preview` make no audio. They use the predicted clock ([Arguments](./cli.md#arguments)).
- A voice in another language than the project is the error `voice-language`. `aula check` finds it for a voice of aula, in both fields. Only a speech server knows a voice that is not of aula. So `aula export`, `aula speak`, `aula build --prebuilt` and the build of the install find it for such a voice. When the server does not have the voice, the error is `voice-not-on-server`.

## Languages

The required `language` of the project's `aula.json` sets the language of every video: `"en"`, `"pt-BR"` or `"es"`. It picks the default voice of the language and its weight file, the G2P and the text of the web app.

| Language | G2P |
| --- | --- |
| en | [aula-voice](https://github.com/lucasavila00/aula-voice)'s neural G2P (British) |
| pt-BR | [aula-voice](https://github.com/lucasavila00/aula-voice)'s neural G2P (Brazilian) |
| es | [aula-voice](https://github.com/lucasavila00/aula-voice)'s neural G2P (Latin American, with the "sh" of Buenos Aires for ll and y) |

A number counts as its spoken words. The rules of the method and their values for each language are in [Editorial rules](./kits.md#editorial-rules).

## Pauses

aula makes all the silence.

| Pause | Value |
| --- | --- |
| Between sentences | `theme.narration.sentencePauseSeconds` (1.0) |
| After each paragraph | `theme.narration.paragraphPauseSeconds` (2.0) |
| After one paragraph, in place of the value of the theme | `paragraphPauseSeconds` of the paragraph |
| After the last paragraph of a chapter, and after the title | 1 second. A `paragraphPauseSeconds` of that paragraph itself wins |
| A card that nobody speaks, from its start to the first word | 1.9 seconds, plus [the time to read its text](#the-cards) |
| After a heading that the narrator speaks | 1.5 seconds |
| After the last paragraph of a video | None: the video ends |

The smallest pause between two sentences or two paragraphs is 0.35 seconds: each sentence keeps a short silence before and after its sound. A smaller value is the error `pause-invalid`.

In the last 0.5 seconds of a chapter, its [last picture fades out](./chapters.md#the-end-of-a-chapter).

So about 2.9 seconds, plus the time to read the heading, pass from the last word of a chapter to the first word of the next one.

A pause is longer only when the narration waits for a move, or for a card of the project that is longer than `m.card`.

To give the viewer more time after one difficult paragraph, give that paragraph its own pause. Its last picture stays still in the pause.

```ts
paragraph`the bank owes more than it holds.`({ sources: [REPORT], paragraphPauseSeconds: 5 }),
```

## The cards

Two options of the theme decide which cards the narrator speaks:

| Option of `theme.narration` | Card | `m.theme` | `method` |
| --- | --- | --- | --- |
| `speakTitle` | The card of the intro, with the title of the video | `true` | `true` |
| `speakHeadings` | The card of each chapter, with its heading | `true` | `false` |

With `false`, the card shows its text in silence: the text has no word times and no captions, and aula does not check its words. The music rises under the card.

The time to read the text of a silent card is the time that the voice of aula needs to say it. aula predicts this time and makes no sound. It is the same with each narrator, so a silent card costs nothing. A longer text has a longer card.

The theme of a project or of a video can change each option, as each other field of the theme:

```ts
export default m.mergeTheme(method, { narration: { speakHeadings: true } });
```

## The script

The narration speaks the title and the paragraph of the intro, then the paragraphs of each chapter, and the heading before them when `speakHeadings` is `true`. A paragraph is its `say` texts joined with one space.

### A sentence

A sentence ends only at the end of a `say`. A `say` that ends with `.`, `!`, `?` or `…` ends one, and closing marks can come after the mark. A `say` with another end goes on in the next `say`. These are two sentences:

```ts
say`Picture a bank as two columns.`,
say`The left column holds what the bank owns,`,
say`mostly loans, with a slice of cash on top.`,
```

One of these marks with more text after it in the same `say` is the error `say-unclear`: a sentence ends there, or the mark belongs to a short word. So write each sentence in a `say` of its own, and [each short word in full](#a-text-that-is-not-clear). A quotation with its own final mark goes at the end of a `say`.

A title and a heading are one sentence each. With no mark at its end, each is read with a period.

A sentence has at most 250 sounds and marks, for every voice: about 40 usual words, or 23 very long ones. A longer one is the error `sentence-too-long`, which gives its sounds and its words. Write it as two sentences: aula never cuts a sentence.

aula does not read mathematics or chemistry. Write the formula as words in `say`, and draw it with `m.MathTex`. A `say` with a formula or with LaTeX is an error.

## Requirements

Narration needs no API key. The first run downloads the weight file of the narrator ([The model file](./site.md#the-model-file)).

## Word timings

Each word of a `say` gets a start time. The move of a `say` starts at its first word. When a move is longer than its `say`, aula puts silence before the next `say` ([Chapters](./chapters.md#how-long-a-move-takes)).

A word is a run with no space.

## Pronunciation

Captions show the text as you write it. Before a voice speaks, aula writes each number and each sign as words: `42` is "forty two". This step is the front end of the voice. The model of the voice learned only from the words that this step writes, so it never gets a digit or a sign.

The step is only for convenience: you write `5%`, and the caption shows `5%`. It does not choose a meaning for you. It reads only a form with one meaning, for each voice:

| Kind | Write | A person says |
| --- | --- | --- |
| Whole number | `4,500`, `45,000` (`45.000` in Portuguese and Spanish) | "four thousand five hundred", "forty five thousand" |
| Decimal | `3.5` (`3,5` in Portuguese and Spanish) | "three point five" |
| Quantity | `20%` (`5 km` too in Portuguese and Spanish) | "twenty percent" |
| Money, in Portuguese and Spanish | `R$ 20`, `US$ 20` | "vinte reais" |
| Range | `10–20` (an en dash), in Portuguese and Spanish | "dez a vinte" |
| Date | `2020-05-02`, `May 2, 2020`, `May 1968` | "May the second, twenty twenty" |
| Time | `9:30 am`, `2:30 pm` (`14h30` in Portuguese and Spanish) | "nine thirty AM" |
| Ordinal | `22nd`, `2ª` | "twenty second" |
| Version, file | `v1.4`, `package.json` | "version one point four", "package dot json" |
| Number with a sign | `~40`, `-5`, `12×` | "about forty", "minus five", "twelve times" |
| Fraction in English | `½`, `2½` | "half", "two and a half" |
| Greek letter | `π`, `β-lactam` | "pi", "beta lactam" |

A word of small letters is always itself. "log", "sin" and "tan" are words. For a function of mathematics, write its full name: "the sine of x".

A pause is `—`.

### A text that is not clear

A form with more than one meaning, and a text that aula cannot read, is the error `say-unclear` of each command that reads the text. No voice has words to speak for it.

When aula knows the readings, the error gives a line for each one. Copy a line into the `say` as `${…}`:

```text
error[say-unclear]: "200" has 2 readings
  1. pronounce("200", { ipa: "duˈzẽtʊs" }) for "duzentos"
  2. pronounce("200", { ipa: "duˈzẽtɐs" }) for "duzentas"
  fix: for another reading, write the words that a person says; or keep it in the captions with pronounce("200", { ipa: "…" })
```

- The captions keep the written word. aula does not look for another reading of a word with `pronounce`. So `pronounce("Dr.", { ipa: "ˈdɒktə" })` keeps a short word with its point, also in the middle of a `say`.
- The line `fix` is for a reading that is not in the lines.
- For the title, each line is an entry of the [video lexicon](#the-video-lexicon).
- `pronounce` takes one word. For a form of more words (`200 mil caixas`), a line gives the words to write.

When aula knows no reading, the error says what to write:

```text
error[say-unclear]: "x²" is not clear: it is a formula, or it has a sign of one, and aula does not read it
  fix: write the words, for example "x squared" or "Control S", and draw a formula with m.MathTex; or keep it in the captions with pronounce("x²", { ipa: "…" })
```

These forms are not read:

| Not read | Why | Write one of these |
| --- | --- | --- |
| `10-20` | A range, a score, a difference or a code | "ten to twenty", "ten minus twenty", "ten twenty" |
| `10 – 20`, `a dog - not a cat` | A range, a minus or a pause | "ten to twenty", `a dog — not a cat`, or the words |
| `2/5/2020` in English | The day or the month is first | `2020-05-02`, `May 2, 2020` |
| `1/3` | A fraction or a date | `⅓`, "one third" |
| `in 1945`, `1024 files`, `room 110` in English | A year, a code or a quantity | `1,024 files`, "nineteen forty five", "one ten" |
| `404` in Portuguese and Spanish | A quantity, or digit by digit | the words |
| `10–20` in English | A range or a score | "ten to twenty", "ten twenty" |
| `3.14`, `3.125` in English and Spanish: two decimals or more after a point. `3.1` and `0.001` are read | A decimal, a version or a time | the words |
| `3.5`, `3.14` in Portuguese | The comma is the mark of a decimal, and a point only separates groups of three digits | `3,14` for the number, `3h14` for a time |
| `19.12.86`, `12.19.86` | A date, or a version | `v19.12.86`, or the date with its month as a word |
| `2 May 2020` in English | "the second of May", or "second of May" after "the" | `May 2, 2020` |
| `May 2` in English | "May the second", or "May two" before a noun | `May 2nd` |
| `5 m`, `3 h`, `5 V`, `5 k`: a sign of one letter after a number | The unit, a scale ("thousand", "million"), or the letter itself, as in "flat 5 L" | the words |
| `2020 ha` in Spanish | "hectáreas", or the verb "ha" | the words |
| `16 GB`, `$5`, `$5 million` in English | "gigabyte" or "gigabytes" | `16 gigabytes`, `a 16 gigabyte stick`, `5 dollars` |
| `the kg` | "kilogram" or "kilograms" | the word |
| `Lei 200/67`, `Ley 3/18` in Portuguese and Spanish | A year of two digits has more than one century | `Lei 200/1967` |
| `24/7` | A fraction, a date or a choice | the words |
| `9:30`, `3:16` | A time, a ratio, a score or a verse | `9:30 am` (`9h30` in Portuguese and Spanish), or the words |
| `y = 3x + 2`, `x²`, `f(x)`, `H₂O`, `Ctrl+S` | A formula, or a text with a sign of a formula | the words: "x squared", "Control S" |
| `5!`, `1,000!`, `n!`, `plan B!`: `!` directly after a number or one letter | A factorial, or a loud end | "five factorial", or a full stop |
| `12"`, `5'`, `5'10"`, `“it was 12”`: a quotation mark or an apostrophe directly after a digit | Inches, feet, minutes or seconds, or the end of a quotation | "twelve inches", "five feet", `“it was twelve”` |
| `3 × 4`, `3 x 4` | "times" or "by" | the words |
| `5m`, `5h`, `5g`, `12x`: a letter that touches a number | A unit, a name or a short word | "five metres", "five million", `12×`; `9h00` for a time in Portuguese and Spanish |
| `$ 20` in Portuguese and Spanish | More than one currency | `R$ 20`, `US$ 20` |
| `$.50`, `5$`, `$P_t$`: a `$` in no form of a price | A price, or a formula | "50 cents", "P at time t" |
| `It ends. It starts.` | A point is at the end of a sentence or of a short word | [Two `say` texts](#a-sentence) |
| `Mr`, `etc`, `eg`, `Dr`, `Gen`, `approx`, `a.m.` | [A short form](#a-short-form), with or without its point | the full word: "Mister", "et cetera", "for example" |
| `art.`, `no.`, `fig.`, `mar.` | [A short form](#a-short-form), or the last word of a sentence | the full word, or the word with its sounds |
| `George V`, `século XIX`, `DC-10`, `V&VI`: a word in capital letters that is a correct Roman number | The number, the ordinal, a year from 1000 in English, the letters, or the word as it is ("mix" for `MIX`) | the words, or the word with its sounds |
| `World War I`, `Then I left` in English: the `I` directly after a word with a capital letter, with no comma or other pause between them | "one", "the first" or the word "I" | "World War One", `Then, I left`, or `I` with its sounds |
| `U.S.`, `J. Smith` | The points of initials | `US`, `J Smith` or the full name |
| `50000` | A number or a code | `50,000`, or the digits as words |
| `200`, `21`, `1938`, `½` in Portuguese and Spanish | "duzentos" or "duzentas" | the words |
| `4.000.000` in Portuguese and Spanish | "quatro milhões" or "quatro milhões de" | `4 milhões de livros` |
| `R$ 1,5 mi` in Portuguese | "milhão" or "milhões" | `R$ 1,5 milhão` or `R$ 1,5 milhões` |

To keep a form in the captions, a formula too, give its sounds: `${pronounce("x²", { ipa: "ˈɛks ˈskwɛəd" })}`.

#### A short form

The short form of a word or of a phrase is an error. The error asks with each meaning that the letters can have:

```text
"Dr" is a short form of more than one word. Pick one:
  1. write "Doctor"
  2. write "Drive"
  fix: for another reading, write the words that a person says; or keep it in the captions with pronounce("Dr", { ipa: "…" })
"art." is a short form, or the word "art" and the end of the sentence. Pick one:
  1. write "article"
  2. pronounce("art", { ipa: "ˈɑːt" }) and then the point, for "art"
  fix: for another reading, write the words that a person says; or keep it in the captions with pronounce("art.", { ipa: "…" })
```

| The short form | It is an error |
| --- | --- |
| Not a word of a dictionary: `Mr`, `etc`, `ie`, `dept`, `Gen`, `min` | with and without its point |
| Also a word of a dictionary: `art.`, `no.`, `fig.` | only with its point. `art` is the word "art" |

aula's lexicon fixes words that the G2P reads badly. To hear how a voice says a word, speak its sentence alone: [`aula speak <out> --video <id> <chapter>:<line>`](./cli.md#speak). Give each other word its reading in one of these places:

- A name (a tool, a product, an organization) or a word of one subject: the lexicon of the kit.
- A word with one reading in one video: the [video lexicon](#the-video-lexicon).
- A word whose reading changes with the context: [`pronounce`](#a-reading-that-depends-on-the-context).

The order for each word: `pronounce`, the video lexicon, aula's lexicon, the G2P.

A reading is `{ ipa: "…" }`: all the sounds of the word, in the International Phonetic Alphabet ([The sounds](#the-sounds)). Each voice speaks these sounds.

### A reading that depends on the context

Use `pronounce` in a `say`. A heading is a `say` too. The title is a text in `aula.json`: give its words a reading in the video lexicon.

```ts
say`The file is 4 ${pronounce("GB", { ipa: "ˈɡɪɡəˌbaɪts" })}.`,
say`The base class is ${pronounce("Mobject", { ipa: "ˈɛm ˈɒbdʒɛkt" })}.`,
heading: say`Why ${pronounce("lead", { ipa: "ˈlɛd" })} pipes failed`,
```

- The first argument is one written word: no space, no square bracket. Captions, cards and the word times show it. The narrator speaks the reading.
- A `say` takes no other `${…}`.
- A word in square brackets with `(/…/)` after it is an error in a `say` (`say-inline-form`).

### The video lexicon

Put the words with one reading in the whole video in `theme.narration.lexicon`. A kit and a playlist give theirs in their theme parts. The video's word replaces the same word of a playlist or kit.

```ts
theme: {
  narration: {
    lexicon: {
      aula: { ipa: "ˈaʊlə" },
      GB: { ipa: "ˈɡɹeɪt ˈbɹɪtən" },
    },
  },
},
```

- It applies to every `say`, the title and the headings.
- The match is the whole word, with the same case. A lowercase key also matches the word with a capital first letter.
- Plain data only: no patterns. A key is one word.
- A plural is its own key.
- Put in a kit lexicon only words that have one reading in each video of the kit.

### The sounds

Write the standard IPA, as a dictionary does, but with no `/` around it.

- Put the stress mark before its syllable: `ˈ` for the main stress, `ˌ` for a weaker one. A word with no stress mark is weak, as "the" is.
- Put a space between two spoken words: `JSONL` is `ˈdʒeɪsən ˈɛl`. It is one written word with one time.
- Give all the sounds of the word, with those of a plural. aula adds the sounds of a possessive `'s` in English.
- Use only the sounds of the language of the project. Another symbol is an error of `aula check` (`pronounce-ipa`, `lexicon-ipa`), which names it.

**English** has British sounds, for each voice:

| Kind | Sounds |
| --- | --- |
| Short vowels | `ɪ` k**i**t, `ɛ` b**e**d, `æ` tr**a**p, `ɒ` l**o**t, `ʌ` c**u**p, `ʊ` f**oo**t, `ə` **a**bout, `i` happ**y**, `u` infl**u**ence |
| Long vowels | `iː` s**ee**, `uː` bl**ue**, `ɑː` st**ar**t, `ɔː` l**aw**, `ɜː` n**ur**se |
| Diphthongs | `eɪ` d**ay**, `aɪ` m**y**, `ɔɪ` b**oy**, `aʊ` n**ow**, `əʊ` g**o**, `ɪə` n**ear**, `ɛə` h**air**, `ʊə` t**our** |
| Consonants | `b d f ɡ h j k l m n p ɹ s t v w z`, `ŋ` si**ng**, `ʃ` **sh**e, `ʒ` vi**s**ion, `θ` **th**in, `ð` **th**is, `tʃ` **ch**air, `dʒ` **j**ob, `x` lo**ch** |

The nasal vowels `æ̃ ɑ̃ ɒ̃ ɔ̃ ɛ̃` are for French words. An American dictionary has other sounds. Write the British one:

| American | Write |
| --- | --- |
| `ɑ` with no length mark | `ɒ` in "lot", `ɑː` in "father" |
| `ɚ`, `ɝ` | `ə` in "water", `ɜː` in "nurse", with no `ɹ` before a consonant or at the end |
| `ɾ` | `t` in "water", `d` in "ladder" |
| `oʊ` | `əʊ` |

**Brazilian Portuguese:**

| Kind | Sounds |
| --- | --- |
| Vowels | `a` c**a**sa, `ɐ` cas**a**, `ɛ` p**é**, `e` m**e**sa, `i` v**i**da, `ɪ` noit**e**, `ɔ` p**ó**, `o` b**o**ca, `u` l**u**a, `ʊ` carr**o** |
| Nasal vowels | `ɐ̃` m**ã**e, `ẽ` t**e**mpo, `ĩ` s**i**m, `õ` b**o**m, `ũ` **u**m |
| Glides | `j` pa**i**, `w` ma**u**, `j̃` mã**e**, `w̃` pã**o** |
| Consonants | `b d f ɡ k l m n p s t v z`, `ɲ` ni**nh**o, `ʎ` fi**lh**o, `ʃ` **ch**á, `ʒ` **j**á, `tʃ` **t**ia, `dʒ` **d**ia, `ɾ` ca**r**o, `r` po**r**ta, `x` **r**ato |

**Spanish** (Latin American, with the "sh" of Buenos Aires):

| Kind | Sounds |
| --- | --- |
| Vowels | `a e i o u`, `j` b**i**en, `w` b**u**eno |
| Consonants | `b d f ɡ k l m n p s t`, `ɲ` ni**ñ**o, `tʃ` **ch**ico, `ʝ` **hi**elo, `x` **j**ota, `ɾ` pe**r**o, `r` pe**rr**o, `ʃ` **ll**uvia, **y**o, **sh**ow |

`θ` is not a sound of these voices: write `s`.

| Word | en | pt-BR | es |
| --- | --- | --- | --- |
| `nginx` | `ˈɛndʒɪn ˈɛks` | `ˈẽdʒĩ ˈʃis` | `ˈentʃin ˈekis` |
| `Docker` | `ˈdɒkə` | `ˈdɔker` | `ˈdokeɾ` |
| `Nguyen` | `ˈwɪn` | `ˈwĩ` | `ˈwin` |

### A sound that is not sure

The voice always has sounds for a word, and they can be wrong. `aula check` gives the warning `sound-unclear` for such a word, one time for each video, at its first use:

| The doubt | Example |
| --- | --- |
| A word can be a name or another word, and its capital letter does not say which one. This is at the start of a sentence, after a colon, after a dash (`—`), after an opening quotation mark, and in a heading or a title where each word has a capital letter. Inside a sentence, a capital letter says that a word is a name. | "Nice is a city in France." and "Nice work.", "Lee llegó tarde." and "Lee la página.", "How to Polish the Table" |
| aula does not know the word, and guesses. About half of these guesses are wrong. | `Vrelkin` |
| aula knows the word, and is not sure how it sounds in this sentence | `bondholders` |

The warning comes from aula. `aula check` always gives it, whatever the narrator of the video is, and it does not ask that voice.

It is usually a good idea to give the sounds of the word. A word that is hard for aula is usually hard for other voices too. With its sounds in the text, each voice is likely to say it right the first time.

The warning has the sounds that the voice of aula gives the word:

```text
12:5 warning[sound-unclear]: "Lee" can be a name or another word, and its capital letter does not say which one: the voice of aula says pronounce("Lee", { ipa: "ˈlee" }); the name is pronounce("Lee", { ipa: "ˈli" })
24:5 warning[sound-unclear]: "Vrelkin": aula does not know it, and guesses how it sounds: pronounce("Vrelkin", { ipa: "ˈvɹɛlkɪn" })
```

1. Listen to the sentence with [`aula speak`](./cli.md#speak).
2. Copy the line when its sounds are right. Correct the sounds first when they are wrong. A word that always sounds the same goes in the video lexicon.

A word with `pronounce`, or with sounds in a lexicon, has no warning, and each voice speaks these sounds. A voice of a speech server finds the sounds of each other word with its own model. So it can say right a word that aula says wrong, or the opposite.

## The music bed

`music` is a required field of a video in `aula.json`:

| Value | The video has |
| --- | --- |
| `"music": { "seed": "my-video" }` | A music bed |
| `"music": false` | No music |

- The seed picks one take of each instrument. Give each video its own seed, such as its folder name. With the method rules, `aula check` warns on the same seed (`music-same-seed`) or the same bed (`music-same-bed`).
- `theme.music.track` is the track. The default is `"major-107"`. [`aula music`](./cli.md#music) lists the tracks, with what each one is good for. Another value is `track-unknown`.
- Each instrument of a track has four takes, so a track has 256 mixes. The same seed gives the same takes in each track.
- [`aula music <out> --seed <text>`](./cli.md#music) makes a sound file of the mix that a video with this seed has.
- To choose another track, write it in the theme module of the video. To choose another mix, change the seed:

  ```ts
  // banks/theme.ts
  export default { music: { track: "minor-94" } } satisfies m.ThemePart;
  ```

  ```json
  "music": { "seed": "banks-2" }
  ```

- The license of the music is Apache-2.0. Its credit is "Music made with Magenta RealTime 2 (Google)". `aula music` prints the links of the license and of the notice.
- A video has no other music settings. The levels, the ducks and the arc are aula's.
- aula measures the loudness of the narration and puts the music 28 LU under it, for each voice. In a long pause, the music is about 18 LU under it.
- The balance of the music also fits the voice. When the mids or the highs of the music are less than 15 dB under the voice of a chapter, they go down, by 10 dB at most.
- The instruments enter across the chapters (an arc): pad and bass always, the pulse from 0.25, the piano from 0.5 of the video.
- The music ducks under speech and rises in pauses of 4 s or more. It also rises under a [card that nobody speaks](#the-cards), to 6 dB under its full level, and it is low again at the first word.
- While the camera has a light or a focus ([The camera](./chapters.md#the-camera)), the music is 6 dB lower. It goes down in 4 s and comes back in 4 s.
- A bed is 4 stems, about 6 to 8 MB. They download into the asset cache ([The model file](./site.md#the-model-file)).
