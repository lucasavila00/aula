# Narration

The narration is the clock of the chapters. aula speaks each text in its engine (WebAssembly), in Node and in the browser.

## Voices

A voice id is `<provider>/<voice>`.

| Voice | Model | Language | License |
| --- | --- | --- | --- |
| `aula/aula` (the default) | [aula-voice](https://github.com/lucasavila00/aula-voice) | every language | Apache-2.0 |
| `phonon/<name>` (25 voices, e.g. `phonon/maeve`) | [Phonon 31M](https://huggingface.co/gradium/phonon-31m-en) | en | Apache-2.0 |
| `phonon/<name>` (12 voices, e.g. `phonon/debora`) | [Phonon 40M pt](https://huggingface.co/gradium/phonon-40m-pt) | pt-BR | CC BY-NC 4.0 |
| `phonon/<name>` (25 voices, e.g. `phonon/rebeca`) | [Phonon 40M es](https://huggingface.co/gradium/phonon-40m-es) | es | CC BY-NC 4.0 |

- The voice is a setting of the run, not of the video. `export --voice` or the player's voice setting gives it. Else `theme.narration.narrator` gives it.
- `check`, `timeline` and `preview` take no `--voice`. They make no audio. They time the narration with the duration predictor of aula-voice (the predicted clock). It is close to the clock of the speech, not exact: a finding near a limit can move.
- A voice of another language than the root is the error `voice-language`.
- A Phonon 40M voice is non-commercial: its notice (`voice.notice` of the catalog) shows on every frame, in the pages and in the MP4 metadata. The notice comes before the notice of the video (`theme.picture.notice`); `false` removes only the notice of the video. There is no option that removes the voice notice.
- Phonon reads text, not phonemes. It gets the `say` of each reading, else the written word.
- A sentence for a Phonon voice has at most 22 spoken words. A longer one is the error `sentence-too-long`.
- Phonon gives no word times. aula-voice speaks the same cue, and a time warp maps its word starts to the Phonon sound.

## Languages

The required `language` of the root's `aula.json` sets the language of every video: `"en"`, `"pt-BR"` or `"es"`. It picks the aula-voice weight file, the G2P and the text of the web app.

| Language | G2P | Pace limit (`fast-chapter`) | `long-paragraph` | Estimate (chars/s) |
| --- | --- | --- | --- | --- |
| en | misaki (British) | 185 words/min | 45 words | 19.5 |
| pt-BR | eSpeak NG `pt-br` | 165 | 40 | 15.7 |
| es | eSpeak NG `es-419` | 165 | 40 | 15.6 |

The root's `theme.ts` sets the limits in `method({ rules })`. A number counts as its spoken words.

pt-BR has a part-of-speech tagger: spaCy's [`pt_core_news_sm` 3.8.0](https://github.com/explosion/spacy-models/releases/tag/pt_core_news_sm-3.8.0), CC BY-SA 4.0. The engine loads it when it first needs pt-BR tags, in Node and in the browser workers. The asset host serves its weights with their license files. No package has them. A failed download stops the work.

Spanish has one too, loaded the same way: spaCy's [`es_core_news_sm` 3.8.0](https://github.com/explosion/spacy-models/releases/tag/es_core_news_sm-3.8.0), GPL-3.0.

### The Portuguese and Spanish rules

The spoken step writes numbers, amounts, units, dates, symbols and file names as words. A number takes the gender of the noun after it. In Spanish, `$` alone is "pesos" and `US$` is "dólares".

## Pauses

aula makes all the silence. Each speech has exactly 150 ms before its first sound and 200 ms after its last sound. The pause between two speeches includes these margins.

| Pause | Value |
| --- | --- |
| Between sentences | `theme.narration.sentencePauseSeconds` (1.0) |
| Between paragraphs | `theme.narration.paragraphPauseSeconds` (2.0) |
| After the title | 1.7 s |
| After a heading | 1.5 s |
| End of a chapter | at least 2.0 s |
| Minimum | 0.35 s |

A pause is longer only when the narration waits for a move.

## The script

The narration speaks the title, then the heading and the paragraphs of each chapter. A paragraph is its `say` texts joined with one space. aula keeps no narration on disk.

Write math as words in `say`, and draw the formula with `m.MathTex`. A `say` with LaTeX is an error.

## Requirements

Narration needs only Node. It needs no API key. The first run downloads the weight file of the narrator ([The model file](./site.md#the-model-file)).

## Word timings

Each word of a `say` gets a start time. The move of a `say` starts at its first word. When a move is longer than its `say`, aula puts silence before the next `say` ([Chapters](./chapters.md#how-long-a-move-takes)).

A word is a run with no space.

## Pronunciation

The spoken step writes numbers, units, amounts, dates, times, powers, symbols and file names as words, before every voice. So no digit gets to a G2P or a voice. Captions show the written text.

aula's lexicon fixes words that misaki reads badly. Its readings use misaki's symbols, and each symbol must be in Kokoro's token table.

- A word that is not a name and that is read badly in every subject: add it to aula's lexicon, with a comment.
- A name (a tool, a product, an organization) or a word of one subject: the lexicon of the kit.
- A class of words that is read badly (a unit, a form of number): add a rule to the spoken step.
- A word with one reading in one video: the [video lexicon](#the-video-lexicon).
- A word whose reading changes with the context: [`pronounce`](#a-reading-that-depends-on-the-context).

The order for each word: `pronounce`, the video lexicon, aula's lexicon, misaki's dictionaries, eSpeak NG.

A reading has `say` (plain text for every provider), `phonemes` (keyed by provider; only `aula` reads phonemes) or both. With `phonemes`, also give a `say`, so a Phonon voice says the word well.

### A reading that depends on the context

Use `pronounce` in a `say`. The title and a heading are `say`s too.

```ts
say`The file is 4 ${pronounce("GB", { say: "gigabytes" })}.`,
say`The base class is ${pronounce("Mobject", { say: "M object", phonemes: { aula: "ˈɛm ˈɒbʤɪkt" } })}.`,
heading: say`Why ${pronounce("lead", { say: "led" })} pipes failed`,
```

- The first argument is one written word: no space, no square bracket. Captions, cards and the word times show it. The narrator speaks the reading.
- A `say` takes no other `${…}`.
- Do not write misaki's inline form (a word in square brackets, then its phonemes between slashes in parentheses) in a `say`. It is an error.

### The video lexicon

Put the words with one reading in the whole video in `theme.narration.lexicon`. A kit and a series give theirs in their theme parts. The video's word replaces the same word of a series or kit.

```ts
theme: m.mergeTheme(theme, {
  narration: {
    lexicon: {
      aula: { say: "ow la", phonemes: { aula: "ˈWlə" } },
      GB: { say: "Great Britain" },
    },
  },
}),
```

- It applies to every `say`, the title and the headings.
- The match is the whole word, with the same case. A lowercase key also matches the word with a capital first letter.
- Plain data only: no patterns. A key is one word.

### Test a reading

```sh
echo '{"text": "I like aula."}' | pnpm aula tokens --video video-lexicon
# {"batches":[{"phonemes":"ˌI lˈIk ˈWlə.","ids":[...]}]}
```

Compare the `phonemes` with the reading that you want. Change the lexicon or `pronounce` until they agree.

### Words whose reading is not clear

`aula check` gives a note (not an error) for each such word, once per video:

- **Unknown:** eSpeak NG guesses it (`Kolmogorov`, `Lottie`).
- **Ambiguous:** aula's lexicon picks one reading (`sin`, `GB`, `*`, `3:00`).
- **No reading for phonon:** a reading has `phonemes` but no `say`.
- **Missing data:** pt-BR and es have no dictionary, so they give one note for the language.

To remove a note, give the word its reading in the video lexicon or with `pronounce`.

## The music bed

`music` is a required field of `AulaVideo`:

```ts
AulaVideo({ title, music: { seed: "my-video" }, chapters }); // a bed
AulaVideo({ title, music: false, chapters }); // no music
```

- The seed picks one take of each instrument. Give each video its own seed, such as its folder name. With the method rules, `aula check` warns on the same seed (`music-same-seed`) or the same bed (`music-same-bed`).
- `theme.music.track` is required for a video with music: `"major-107"`, `"major-125"` or `"minor-94"`. None is `track-missing`; another value is `track-unknown`.
- A video has no other music settings. The levels, the ducks and the arc are aula's.
- The instruments enter across the chapters (an arc): pad and bass always, the pulse from 0.25, the piano from 0.5 of the video.
- The music ducks under speech and rises in pauses of 4 s or more.
- A bed is 4 stems, about 6 to 8 MB. They download into the asset cache ([The model file](./site.md#the-model-file)).
