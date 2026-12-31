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
| es | [aula-voice](https://github.com/lucasavila00/aula-voice)'s neural G2P (Latin American) |

A number counts as its spoken words. The rules of the method and their values for each language are in [Editorial rules](./kits.md#editorial-rules).

## Pauses

aula makes all the silence.

| Pause | Value |
| --- | --- |
| Between sentences | `theme.narration.sentencePauseSeconds` (1.0) |
| After each paragraph | `theme.narration.paragraphPauseSeconds` (2.0) |
| After one paragraph, in place of the value of the theme | `paragraphPauseSeconds` of the paragraph |
| After the last paragraph of a chapter | The pause of the paragraph, and at least 2 seconds |

In the last 0.5 seconds of a chapter, its [last picture fades out](./chapters.md#the-end-of-a-chapter).

A pause is longer only when the narration waits for a move.

To give the viewer more time after one difficult paragraph, give that paragraph its own pause. Its last picture stays still in the pause.

```ts
paragraph`the bank owes more than it holds.`({ sources: [REPORT], paragraphPauseSeconds: 5 }),
```

## The script

The narration speaks the title, then the heading and the paragraphs of each chapter. A paragraph is its `say` texts joined with one space.

A sentence has at most 250 sounds and marks, for every voice: about 40 usual words, or 23 very long ones. A longer one is the error `sentence-too-long`, which gives its sounds and its words. Write it as two sentences: aula never cuts a sentence.

Write math as words in `say`, and draw the formula with `m.MathTex`. A `say` with LaTeX is an error.

## Requirements

Narration needs no API key. The first run downloads the weight file of the narrator ([The model file](./site.md#the-model-file)).

## Word timings

Each word of a `say` gets a start time. The move of a `say` starts at its first word. When a move is longer than its `say`, aula puts silence before the next `say` ([Chapters](./chapters.md#how-long-a-move-takes)).

A word is a run with no space.

## Pronunciation

aula writes a number, a sign or a file name as words, before every voice, when its form has one reading (`12x`, `$5M`, `10-20%`, `v1.4.2`, `C++`). For each other form, `aula check` gives a [note](#words-whose-reading-is-not-clear), and you pick the words. Until then, each voice says only the numbers and the letters of the form: `foo=bar` is "foo bar", and `__` is silent. A number takes the gender of the noun after it. In Spanish, `$` alone is "pesos" and `US$` is "dólares". Captions show the written text.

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

**Spanish** (Latin American):

| Kind | Sounds |
| --- | --- |
| Vowels | `a e i o u`, `j` b**i**en, `w` b**u**eno |
| Consonants | `b d f ɡ k l m n p s t`, `ɲ` ni**ñ**o, `tʃ` **ch**ico, `ʝ` **ll**uvia, `x` **j**ota, `ɾ` pe**r**o, `r` pe**rr**o, `ʃ` **sh**ow |

`θ` is not a sound of these voices: write `s`.

| Word | en | pt-BR | es |
| --- | --- | --- | --- |
| `nginx` | `ˈɛndʒɪn ˈɛks` | `ˈẽdʒĩ ˈʃis` | `ˈentʃin ˈekis` |
| `Docker` | `ˈdɒkə` | `ˈdɔker` | `ˈdokeɾ` |
| `Nguyen` | `ˈwɪn` | `ˈwĩ` | `ˈwin` |

### Words whose reading is not clear

`aula check` gives a note (not an error) for each such word, once per video:

- **Ambiguous:** in English, aula's lexicon picks one reading (`sin`, `GB`, `*`, `3:00`).
- **Unknown:** the G2P does not know the word and guesses how it sounds (`Manim`). About half of these guesses are wrong.
- **Unsure:** the G2P knows the word, but it is not sure how it sounds here.
- **Unread:** the word has a digit or a sign, and aula has no rule for it (`Ca2+`, `24/7`, `10 - 3`, `n!`). The note shows the words that the voice says.

To remove a note, give the word its reading in the video lexicon or with `pronounce`. For an unread word, write the words in the `say`, or keep the form in the captions: `${pronounce("24/7", { ipa: "ˈtwɛnti ˈfɔː ˈsɛvən" })}`. `pronounce` takes one word, so write `10 - 3` as "ten minus three".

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
- The music ducks under speech and rises in pauses of 4 s or more.
- While the camera has a light or a focus ([The camera](./chapters.md#the-camera)), the music is 6 dB lower. It goes down in 4 s and comes back in 4 s.
- A bed is 4 stems, about 6 to 8 MB. They download into the asset cache ([The model file](./site.md#the-model-file)).
