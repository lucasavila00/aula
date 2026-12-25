# Narration

The narration is the clock of the chapters. aula speaks each text in its engine, in the command and in the browser.

## Voices

A voice id is `<family>/<speaker>`: the family of its model and the speaker. A voice has the same id in the browser, in `aula export` and on aula-cloud.

| Voice | Model | Language | License |
| --- | --- | --- | --- |
| `aula/george` (the default for en) | [aula-voice](https://github.com/lucasavila00/aula-voice) | en | Apache-2.0 |
| `aula/dora-pt` (the default for pt-BR) | [aula-voice](https://github.com/lucasavila00/aula-voice) | pt-BR | Apache-2.0 |
| `aula/dora-es` (the default for es) | [aula-voice](https://github.com/lucasavila00/aula-voice) | es | Apache-2.0 |
| `phonon/<speaker>` (25 voices, e.g. `phonon/maeve`) | [Phonon 31M](https://huggingface.co/gradium/phonon-31m-en) | en | Apache-2.0 |
| `phonon/<speaker>` (12 voices, e.g. `phonon/debora`) | [Phonon 40M pt](https://huggingface.co/gradium/phonon-40m-pt) | pt-BR | CC BY-NC 4.0 |
| `phonon/<speaker>` (25 voices, e.g. `phonon/rebeca`) | [Phonon 40M es](https://huggingface.co/gradium/phonon-40m-es) | es | CC BY-NC 4.0 |

- `theme.narration.narrator` is the initial narrator. It defaults to the voice of the language. A viewer can select another voice. On aula-cloud and on a site of `aula build --prebuilt`, it must be one of the prebuilt voices. `aula export --voice <id>` overrides the initial narrator.
- `theme.narration.prebuiltVoices` lists the prebuilt voices: their final sound, with the music, is made before playback, by aula-cloud or by [`aula build --prebuilt`](./cli.md#build). It defaults to the initial narrator alone. A list without that narrator gives `narrator-not-prebuilt`.
- Each field comes from the video, then its series, then the theme of `aula.json`. A host can override both for a built site.
- If `aula.json` sets `cloud`, name only voices that aula-cloud makes: `aula/george` and the English `phonon/<speaker>` voices. Another voice in `prebuiltVoices` gives `voice-not-on-cloud`. With no `theme.narration`, the video starts with the voice of the language.
- A voice keeps its id when its model changes. An id that is not in the table is the error `voice-unknown`.
- `check`, `timeline` and `preview` take no `--voice`. They make no audio. They use the predicted clock ([Arguments](./cli.md#arguments)).
- A voice of another language than the repository is the error `voice-language`. `aula check` finds it in both fields; `aula export --voice` finds it for the voice of the run.
- A Phonon 40M voice is non-commercial: its notice (`voice.notice` of the catalog) shows on every frame, in the pages and in the MP4 metadata. The notice comes before the notice of the video (`theme.picture.notice`); `false` removes only the notice of the video. There is no option that removes the voice notice.
- Phonon reads text, not phonemes. It gets the `say` of each reading, else the written word.

## Languages

The required `language` of the repository's `aula.json` sets the language of every video: `"en"`, `"pt-BR"` or `"es"`. It picks the default voice of the language and its weight file, the G2P and the text of the web app.

| Language | G2P |
| --- | --- |
| en | [aula-voice](https://github.com/lucasavila00/aula-voice)'s neural G2P (British) |
| pt-BR | [aula-voice](https://github.com/lucasavila00/aula-voice)'s neural G2P (Brazilian) |
| es | [aula-voice](https://github.com/lucasavila00/aula-voice)'s neural G2P (Latin American) |

A number counts as its spoken words. The rules of the method and their values for each language are in [Editorial rules](./kits.md#editorial-rules).

## Pauses

aula makes all the silence.

| Pause | Value |
| --- | --- |
| Between sentences | `theme.narration.sentencePauseSeconds` (1.0) |
| Between paragraphs | `theme.narration.paragraphPauseSeconds` (2.0) |

A pause is longer only when the narration waits for a move.

## The script

The narration speaks the title, then the heading and the paragraphs of each chapter. A paragraph is its `say` texts joined with one space.

A sentence has at most 22 spoken words and at most 250 phonemes, for every voice (`sentence-too-long`). A sentence of long words can have too many phonemes with fewer than 22 words. Write it as two sentences: aula never cuts a sentence.

Write math as words in `say`, and draw the formula with `m.MathTex`. A `say` with LaTeX is an error.

## Requirements

Narration needs no API key. The first run downloads the weight file of the narrator ([The model file](./site.md#the-model-file)).

## Word timings

Each word of a `say` gets a start time. The move of a `say` starts at its first word. When a move is longer than its `say`, aula puts silence before the next `say` ([Chapters](./chapters.md#how-long-a-move-takes)).

A word is a run with no space.

## Pronunciation

aula writes a number, a sign or a file name as words, before every voice, when its form has one reading (`12x`, `$5M`, `10-20%`, `v1.4.2`, `C++`). For each other form, `aula check` gives a [note](#words-whose-reading-is-not-clear), and you pick the words. A number takes the gender of the noun after it. In Spanish, `$` alone is "pesos" and `US$` is "dólares". Captions show the written text.

aula's lexicon fixes words that the G2P reads badly. The phonemes of a reading use the symbols that `aula tokens` shows ([Test a reading](#test-a-reading)). Another symbol is an error.

- A name (a tool, a product, an organization) or a word of one subject: the lexicon of the kit.
- A word with one reading in one video: the [video lexicon](#the-video-lexicon).
- A word whose reading changes with the context: [`pronounce`](#a-reading-that-depends-on-the-context).

The order for each word: `pronounce`, the video lexicon, aula's lexicon, the G2P.

A reading has `say` (plain text for every family), `phonemes` (keyed by family; only `aula` reads phonemes) or both. With `phonemes`, also give a `say`, so a Phonon voice says the word well.

### A reading that depends on the context

Use `pronounce` in a `say`. The title and a heading are `say`s too.

```ts
say`The file is 4 ${pronounce("GB", { say: "gigabytes" })}.`,
say`The base class is ${pronounce("Mobject", { say: "M object", phonemes: { aula: "ˈɛm ˈɒbʤɪkt" } })}.`,
heading: say`Why ${pronounce("lead", { say: "led" })} pipes failed`,
```

- The first argument is one written word: no space, no square bracket. Captions, cards and the word times show it. The narrator speaks the reading.
- A `say` takes no other `${…}`.
- Do not write the inline form (a word in square brackets, then its phonemes between slashes in parentheses) in a `say`. It is an error.

### The video lexicon

Put the words with one reading in the whole video in `theme.narration.lexicon`. A kit and a series give theirs in their theme parts. The video's word replaces the same word of a series or kit.

```ts
theme: m.mergeTheme(theme, {
  narration: {
    lexicon: {
      aula: { say: "ow la", phonemes: { aula: "ˈaʊlə" } },
      GB: { say: "Great Britain" },
    },
  },
}),
```

- It applies to every `say`, the title and the headings.
- The match is the whole word, with the same case. A lowercase key also matches the word with a capital first letter.
- Plain data only: no patterns. A key is one word.
- A plural is its own key.
- Put in a kit lexicon only words that have one reading in each video of the kit.

### Test a reading

Give a chapter to see the reading of each of its `say`s, with the video lexicon and each `pronounce`:

```sh
npx aula tokens --video <id> <chapter>
# {"file":"my-video/sizes.ts","line":22,"text":"The file is 4 GB.","phonemes":"ðə fˈaɪl ɪz fˈɔː ɡˈɪɡəbˌaɪts."}
```

Give a text on stdin to test a word that is not in a `say`. This form uses the video lexicon, and it has no `pronounce`:

```sh
echo '{"text": "I like aula."}' | npx aula tokens --video <id>
# {"batches":[{"phonemes":"aɪ lˈaɪk ˈaʊlə.","ids":[...]}]}
```

Compare the `phonemes` with the reading that you want. Change the lexicon or `pronounce` until they agree.

The phonemes are those of the `aula` voices, also when the narrator of the video is a Phonon voice. A Phonon voice reads the `say` of a reading, and `aula tokens` does not show it.

### Words whose reading is not clear

`aula check` gives a note (not an error) for each such word, once per video. The notes are for the voices that the video names in `narrator` and `prebuiltVoices` (with none, the default voice of the language):

| Voices of the video | Notes about words: ambiguous, unread | Notes about sounds |
| --- | --- | --- |
| Only `aula` | Yes | Unknown, unsure |
| Only `phonon` | Yes | No `say` |
| Both | Yes | Unknown, unsure, no `say` |

aula cannot see how a Phonon voice says a word. For such a voice, listen to the speech.

- **Ambiguous:** in English, aula's lexicon picks one reading (`sin`, `GB`, `*`, `3:00`).
- **Unknown:** the aula voices do not know the word and guess its phonemes (`Manim`). About half of these guesses are wrong.
- **Unsure:** the aula voices know the word, but they are not sure of its phonemes here.
- **Unread:** the word has a digit or a sign, and aula has no rule for it (`Ca2+`, `24/7`, `10 - 3`, `n!`). The voice can say it badly.
- **No `say`:** a reading has `phonemes` but no `say`, so a Phonon voice says the word as written.

A note for an unknown or an unsure word has its phonemes. To remove a note, give the word its reading in the video lexicon or with `pronounce`. For an unread word, write the words in the `say`, or keep the form in the captions: `${pronounce("24/7", { say: "all day, every day" })}`. `pronounce` takes one word, so write `10 - 3` as "ten minus three".

## The music bed

`music` is a required field of `AulaVideo`:

```ts
AulaVideo({ title, music: { seed: "my-video" }, chapters }); // a bed
AulaVideo({ title, music: false, chapters }); // no music
```

- The seed picks one take of each instrument. Give each video its own seed, such as its folder name. With the method rules, `aula check` warns on the same seed (`music-same-seed`) or the same bed (`music-same-bed`).
- `theme.music.track` is the track: `"major-107"` (the default), `"major-125"` or `"minor-94"`. Another value is `track-unknown`.
- A video has no other music settings. The levels, the ducks and the arc are aula's.
- aula measures the loudness of the narration and puts the music 28 LU under it, for each voice. In a long pause, the music is about 18 LU under it.
- The instruments enter across the chapters (an arc): pad and bass always, the pulse from 0.25, the piano from 0.5 of the video.
- The music ducks under speech and rises in pauses of 4 s or more.
- A bed is 4 stems, about 6 to 8 MB. They download into the asset cache ([The model file](./site.md#the-model-file)).
