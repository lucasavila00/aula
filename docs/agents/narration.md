# Narration

The narration is the clock of the chapters. The default narrator is [aula-voice](https://github.com/lucasavila00/aula-voice), on WebAssembly, on every machine. The other voices are in [Voices](#voices).

The design of the voices (the voice of a run, the fallback to aula-voice, the word times and the split of the text) is in [ADR 03: Voices](../adr/03-voices.md).

aula-voice is Kokoro v1.0's British English female voice `bf_emma`, distilled into a small model (approximately 8.5 million parameters, 24 kHz). It has a transformer body (a text encoder, a duration predictor and frame transformers) and a `convnext-src` sound head (ConvNeXt blocks with a seeded harmonic source as input: full level up to 2.5 kHz, then a soft edge that falls to zero at 5 kHz, then an inverse STFT with a window of 600 samples, 25 ms, and a hop of 300). An aperiodic part of the head makes breath and /s/: for each bin it scales the STFT of a fixed noise, a hash of the sample index (aula-voice issue #146). It gives a duration for each token, and it has no random input, so the same text gives the same audio. It reads the tokens of `aula tokens`: misaki's British G2P (in the engine) and Kokoro's token table. The model, its sources, its training data and their licenses are in the release [v0.2.13](https://github.com/lucasavila00/aula-voice/releases/tag/v0.2.13) and its [model card](https://github.com/lucasavila00/aula-voice/releases/download/v0.2.13/MODEL_CARD.md).

## Voices

The voice is a setting of the run, never of the video ([#934](https://github.com/lucasavila00/aula/issues/934)). `--voice <voice>` of `export`, or the voice setting of the player, gives it. Else the `narration.narrator` of the theme of the video gives it ([Kits](./kits.md#themes): its own part, else the nearest series above it that gives one, else `m.theme`, `aula/aula`). The id of a voice is `<provider>/<voice>` ([#1071](https://github.com/lucasavila00/aula/issues/1071)): the provider is the code that runs the voice, `aula` or `phonon`. The voices are in one table (`VOICES` of `aula-voice`): `aula/aula` (the model aula-voice), the 25 English voices of [Phonon 31M](https://huggingface.co/gradium/phonon-31m-en) (`phonon/<name>`, for example `phonon/maeve`), the 12 Brazilian Portuguese voices of [Phonon 40M pt](https://huggingface.co/gradium/phonon-40m-pt) (#1438; for example `phonon/debora`; the id is the name in lower case with no accent), and the 25 Spanish voices of [Phonon 40M es](https://huggingface.co/gradium/phonon-40m-es) (#1440; for example `phonon/rebeca`). `fixtures/voice-phonon/` gives `phonon/maeve` as its narrator. `export` uses the voice of the run so given; `check`, `timeline` and `preview` take no `--voice`, do not read the narrator of the theme, and make no audio: they time the narration only with the durations of aula-voice (#1384).

- **Phonon** runs on its WebAssembly runtime `phonon-tts` (pinned, with its SIMD build: Relaxed SIMD can give other bits on another CPU). Its inputs are constants (the q8 weights, the temperature 0.3 and a fixed seed), so a cue gives the same samples on each run and on each machine. Its files come from the host of aula's models, `https://aula.lucasavila.com/aula-models/phonon/<sha256>/<file>`, through the asset cache, as aula-voice's weight file does.
- **It reads text, not phonemes.** It gets the plain words of a cue (`plain` of a script cue): each word with the `say` of its reading, else the written word. A reading of the lexicon or of `pronounce` has a `say` for every provider and `phonemes` for the providers that read phonemes (only `aula`, [#1132](https://github.com/lucasavila00/aula/issues/1132)). `aula check` gives a note for each word whose reading has phonemes but no `say`, in each run.
- **One sentence for each call.** aula gives each sentence of a cue (`sentences` of a script cue) to Phonon in its own call, and joins the sounds. A sentence has at most 22 spoken words (`CHUNK_WORDS`: the words after the lexicon and `pronounce`, with each number as its words), so the runtime never cuts it; a longer one is the error `sentence-too-long` of `aula check`, at its `say`.
- **Word times.** Phonon gives no durations. aula-voice speaks the same cue, and a time warp (DTW, `warp` of the engine) of the two sounds maps aula-voice's word starts to the Phonon sound. The start of each sentence is a fixed anchor. Refer to [ADR 03](../adr/03-voices.md).

## Languages

A root narrates in one language, set in the required `language` field of its `aula.json` (#1429, #1449): `"en"` for English (its voices are British and American English), `"pt-BR"` for Brazilian Portuguese, or `"es-419"` for Latin American Spanish (#1418). The language is not in the theme and no video gives it: every video of the root has it, and it picks the model and the phonemizer of `aula/aula` for the whole run — `check`, `preview`, `timeline` and `export` time and speak with the durations of the model of the language, whatever the voice of the run, and the player downloads the weight file of the language. A missing `language`, or a value other than `"en"`, `"pt-BR"` and `"es-419"`, is `bad-aula-json`, naming the `aula.json`. `aula export` writes the language of the video on the subtitle track (`eng`, `por` for pt-BR, `spa` for es-419).

`aula/aula` is a voice of every language, with the same id, and the default voice of every language: the language gives its files and its G2P, not a new voice id. For English they are the release [v0.2.13](https://github.com/lucasavila00/aula-voice/releases/tag/v0.2.13) and misaki's British G2P above. For pt-BR they are the release [v0.0.1-pt-br](https://github.com/lucasavila00/aula-voice/releases/tag/v0.0.1-pt-br): the same student with no change, trained from zero on Kokoro's `pf_dora` (25.37 h) at step 70,000, its weight file (`6d322126…`) from `https://aula.lucasavila.com/aula-voice/models/aula-voice-pt-br/`. Its `config.json` has `"language": "pt-BR"` in `student_config`: the engine tolerates that key and does not branch on it, because the weight file is already per-language (the selection is the `aula.json` above, made here, not in the engine). The G2P is eSpeak NG `pt-br` through misaki's `EspeakG2P` (`portuguesePhonemizer`, in the engine), with the Portuguese rules of the spoken step below and the video lexicon, as English has misaki and its lexicon. For es-419 they are the release [v0.0.2-es-419](https://github.com/lucasavila00/aula-voice/releases/tag/v0.0.2-es-419): the same student with no change, trained from zero on Kokoro's `ef_dora` (28.36 h) at step 90,000, its weight file (`61bb1e4d…`) from `https://aula.lucasavila.com/aula-voice/models/aula-voice-es-419/`, and its G2P eSpeak NG `es-419` (`spanishPhonemizer`), with the Spanish rules of the spoken step below. The Spanish is Latin American because Kokoro and eSpeak NG have no Argentinian Spanish, and `es-419` is the nearest: it has no /θ/ (`c` before `e` or `i` and `z` are /s/: "cielo" is `sjˈelo`) and it has /ʝ/ for `ll`. The voice reads the phonemes, so it says what `es-419` writes; the melody and the timbre come from `ef_dora`. Each Phonon voice speaks the language of its model only (`speaks` of `aula-engine`): the Phonon 31M voices English, the Phonon 40M pt voices pt-BR (#1438), and the Phonon 40M es voices es-419 (#1440: the Latin American `es-mx` voices first, then the `es-es` voices of Spain). A video with a voice of another language — the theme's narrator or `--voice` — is the error `voice-language`, which lists the voices of its language, and the player's dialog of the voices shows the voices of the language of the video only. The runtime reads the pt-BR voices in `pt` and the Spanish voices in `es`. There are no "unknown word" notes in pt-BR and es-419: eSpeak NG reads every word by its rules, and the ambiguous list is English.

The limits that count words differ, because Portuguese and Spanish words are longer: `fast-chapter` is 165 words a minute and `long-paragraph` is 40 words for pt-BR and for es-419 (English: 185 and 45; estimates that the owner's review confirms or changes), given by the root's `theme.ts` in `method({ rules })` (refer to [Scripts 8](../../packages/aula-method/RULES.md#scripts)). A number counts as its words, in each language: the pace of a chapter counts the spoken words of its phonemes in pt-BR as in English, and the sentence limit (`sentence-too-long`, 22 words in each language) counts the words of the spoken step. The estimate of a chapter that is not drawn speaks 15.7 characters a second for pt-BR and 15.6 for es-419 (each measured on the paragraphs of its fixture root), against 19.5 for English.

### Licenses

| Voices | Model | License |
| --- | --- | --- |
| `aula/aula` (every language) | aula-voice | Apache-2.0, free for any use |
| The 25 English Phonon voices | [Phonon 31M](https://huggingface.co/gradium/phonon-31m-en) | Apache-2.0, free for any use |
| The 12 pt-BR Phonon voices | [Phonon 40M pt](https://huggingface.co/gradium/phonon-40m-pt) | [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/): no commercial use, and attribution |
| The 25 Spanish Phonon voices | [Phonon 40M es](https://huggingface.co/gradium/phonon-40m-es) | [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/): no commercial use, and attribution |

Attribution: "Phonon 40M by Gradium (CC BY-NC 4.0), built on Pocket TTS and Mimi by Kyutai". The voice files of the catalogue are Apache-2.0 for every language; the license of a voice is the license of its model (`license` of `NARRATORS`, and the card of its `VOICES` entry). The asset host serves each 40M file with the CC BY-NC 4.0 `LICENSE` and a `NOTICE` beside it (`packages/dev-scripts/phonon/`).

A video whose voice is a Phonon 40M voice shows `VOICE_NOTICE` ("Voice: Phonon 40M by Gradium (CC BY-NC 4.0). Not for commercial use.") as its notice (`theme.picture.notice`): on every frame, the title card too, in the notice band, on its pages, and in the `comment` and `copyright` of the MP4 of `aula export`, first, before the notice of the video when it has one (`VOICE_NOTICE · <notice>`). The voice is the one that speaks (#1460, #1461): `resolveVideos` derives every video from what its authors wrote and the inputs of the run (the root's theme and language, the viewer's pick or `--voice`, and `--notice`), and the notice follows that voice, so no theme part (`notice: false` too) and no `--notice` removes or moves it. `aula export --voice` of a Phonon 40M voice prints it. In the player, a pick of such a voice loads the video again for it: the notice shows on its frames and its title block. The player's dialog marks each such voice "non-commercial". An English voice never adds a notice.

### The Portuguese and Spanish rules

The spoken step (`crates/aula-voice-g2p/src/spoken/`, [Numbers, amounts, units and dates](#numbers-amounts-units-and-dates)) has its own rules and number words for pt-BR (`pt.rs`) and es-419 (`es.rs`), each with tests. No English rule runs for them. A number takes the gender of the noun after it:

| Form | Example | pt-BR | es-419 |
| --- | --- | --- | --- |
| A number | `1.024`, `3,5`, `-2,5`, `007` | "mil e vinte e quatro", "três vírgula cinco", "menos dois vírgula cinco", "zero zero sete" | "mil veinticuatro", "tres coma cinco", "menos dos coma cinco", "cero cero siete" |
| A unit after a number | `25°C`, `10 km/h`, `1 h`, `1 km` | "vinte e cinco graus Celsius", "dez quilômetros por hora", "uma hora", "um quilômetro" | "veinticinco grados Celsius", "diez kilómetros por hora", "una hora", "un kilómetro" |
| An amount | `R$ 20` / `$ 20`, `R$ 3,50` / `$ 3,50`, `US$ 20`, `R$ 3,5 milhões` / `$ 3,5 millones` | "vinte reais", "três reais e cinquenta centavos", "vinte dólares", "três vírgula cinco milhões de reais" | "veinte pesos", "tres pesos con cincuenta centavos", "veinte dólares", "tres coma cinco millones de pesos" |
| A percent, an ordinal | `12%`, `3º`, `3ª` | "doze por cento", "terceiro", "terceira" | "doce por ciento", "tercero", "tercera" |
| A date, a time | `02/12/2026`, `2026-12-02`, `9:30` | "dois de dezembro de dois mil e vinte e seis", "nove e trinta" | "dos de diciembre de dos mil veintiséis", "nueve y treinta" |
| A symbol alone | `=>`, `!=`, `<`, `#`, `∑`, `∈` | "seta", "diferente de", "menor que", "cerquilha", "soma", "pertence a" | "flecha", "distinto de", "menor que", "numeral", "suma", "pertenece a" |
| A file name, an extension, a power | `package.json`, `.ts`, `x²`, `10⁻³` | "package ponto json", "ponto ts", "x ao quadrado", "dez elevado a menos três" | "package punto json", "punto ts", "x al cuadrado", "diez elevado a menos tres" |

In es-419, `$` alone is "pesos" (many Latin American countries write the peso with `$`), and `US$` is "dólares". A video about another currency writes its name as a word. `¿` and `¡` stay with the first word of their sentence. `fixtures/language-pt-br/` and `fixtures/language-es/` are the fixture roots: one video of two chapters in Brazilian Portuguese, and the same video in Spanish, with no paragraph over the limit of its language and no chapter over its pace.

## Where it runs

aula-voice has a clock (`time`: the length and the word times) and a speech (`speak`). It runs on aula's engine in each place:

| Place | How it runs |
| --- | --- |
| CLI | aula's engine (aula-voice-tts, in the engine's WebAssembly component), on the CLI's [worker pool](./development.md#the-worker-pool): each cue is a task on the next free worker, and each worker loads its own instance of the model (`aulaVoice` of `aula-voice/node`) on its first cue. Its `time` is its `speak` without the samples. |
| `aula web` | WebAssembly, in a worker of the page, as in a site. The server gives the page the weight file. The page uses `speak` alone: it draws each chapter on the speeches of its cues (refer to [Word timings](#word-timings)). |
| A site (`aula site`) | The same engine, in a worker of the page. The page uses `speak`, as in `aula web`. |

### The release and the download

The CLI has no native inference code. aula-voice runs on aula's engine (`tts` of `@beff/aula`). The release [v0.2.13](https://github.com/lucasavila00/aula-voice/releases/tag/v0.2.13) of aula-voice has the raw model aula uses: `model.safetensors` (the float32 weights) and `config.json` (the settings and the vowel ids). The engine's weight file (`aula-voice.avw`) is made from them: the conversion gives the same bytes on every machine, and `packages/tts-tests/test/release.test.ts` checks it. aula pins the weight file by size and SHA-256 and downloads it (about 34 MB) from its host, the asset host (`aula.lucasavila.com`, `AULA_VOICE_HOST`, #956). The npm package of the CLI has no model file: the CLI keeps the file in its asset cache, and `aula web` serves it to its page. A site has no copy: its page downloads the file from the host.

No training clip is longer than 15 seconds. So the narrator phonemizes each sentence of a cue alone, and cuts it into calls of at most 250 tokens (about 15 seconds), at a clause first, else at a word (`splitPhonemes`). Each call has the pad token at its two ends, and the calls of a sentence go one after the other. Then it gives the audio of each sentence to `pacedSpeech`, which cuts the silence and puts the sentences one after the other with the pause between sentences (refer to [Pauses](#pauses)).

## Pauses

aula puts all the silence of the narration ([#1009](https://github.com/lucasavila00/aula/issues/1009)). A pause is the time from the last sound of one speech to the first sound of the next. Each voice cuts its own silence around each sentence and keeps a fixed margin, so no voice adds to a pause. All voices use one path, so a pause is the same for each voice:

- A voice makes the audio of each sentence of a cue. aula-voice also gives the word times of each sentence from its token lengths; a Phonon voice takes its word times from aula-voice.
- `pacedSpeech` (`pace.ts`) finds the sound of each sentence: from the first to the last 10 ms frame above -40 dBFS. It keeps the voice's audio from 150 ms before the first sound (`LEAD_MARGIN`) to 200 ms after the last sound (`TRAIL_MARGIN`), so soft onsets (/h/, /f/, /s/) and the decay of the last sound stay ([#1075](https://github.com/lucasavila00/aula/issues/1075)). Silence fills a margin where the audio is shorter. So each speech has exactly 150 ms before its first sound and 200 ms after its last sound, for each voice.
- The outer 10 ms of each margin fade in or out, so the cut does not click. No sample of the sound changes.
- The margins are part of the pause. Between two sentences, `pacedSpeech` puts the pause less the two margins. Between two cues, the engine's `narration()` (`crates/aula-script/src/narration.rs`) puts the next speech the pause less the two margins after the end of the samples of the speech before it. A pause shorter than 0.35 s is heard as 0.35 s. The margins are constants of the engine (`engine.constants()`); `aula-engine` has them as values, and `constants.test.ts` checks that they are the engine's.
- A speech gives the start of the samples of each of its sentences (`Speech.sentences`, from `pacedSpeech`), and the engine puts them on its cue (`NarrationCue.sentences`). A speech with no sentence starts (the estimate, or a fake narrator of the tests) has no margins: the whole pause is after it.
- The clock of a cue (`time`) is its speech without the samples (`speechNarrator`). So `time` makes the audio. The narrator keeps its last 16 speeches, so `speak` after `time` on the same worker does not make the audio again.
- A cue also has a predicted clock (`predict`, #1362): aula-voice's duration predictor alone gives the word times and the length, with no sound at all: no frame transformers, no sound head, and (for a Phonon voice) no Phonon. It runs the same pipeline (the same phonemes, the same calls, the same word alignment) with `TtsModel.durations` in place of `speak`, and its sound of a sentence is from the start of its first token with a sound phoneme to the end of its last one; `paceSpans` (`pace.ts`) then puts the same margins and the same pause around it. The predicted clock is close to the clock of the speech, but not exact: the sound scan finds the first and last loud frame of the audio, and the predicted span is the span of the tokens, so a soft onset or a decay can move a start or an end by a token. `check`, `timeline` and `preview` time every cue with the predicted clock (#1384), whatever the narrator of the theme; only `export` (and `aula web` and a site) keep the clock of the sound.

The pause between two sentences of a paragraph is `sentencePauseSeconds` (default 1.0), and the pause between two paragraphs is `paragraphPauseSeconds` (default 2.0): fields of the `narration` of the theme ([Kits](./kits.md#themes)). The other pauses are fixed. After the title it is 1.7 seconds, and after a heading it is 1.5 seconds: the card docks 1.0 second after the cue ends. At the end of a chapter it is at least 2.0 seconds. A pause is longer only when the narration waits for a move. `packages/dev-scripts/test/pauses.test.ts` measures the pauses that you hear in the audio of aula-voice and of a Phonon voice: each is within 20 ms of the set value.


The CLI commands `check`, `timeline` and `preview` use the predicted clock and make no audio, and `export` narrates. Only `export` takes `--voice`, which gives the voice of the run ([Voices](#voices)); the other three ignore the voice of the run and the narrator of the theme (#1384). They give all the cues of the video to the worker pool at once, so the cues are made in parallel (the pool grows to one worker for each core when many cues wait), and they read the results in the order of the script. Each worker runs the same WebAssembly build on the same inputs as one process and as the browser, so each cue gives the same samples and word times with any number of workers (`packages/dev-scripts/test/cue-pool.test.ts`). Each worker holds its own copy of the model and the G2P data: the first worker adds about 340 MB to the process, each other one about 80 MB. A cue that fails stops the narration with its error, and stops the other cues.

## The script

The narration speaks the title, then for each chapter its heading and its paragraphs. A paragraph is its `say` texts joined with one space. A heading without a final mark ends with a period.

aula keeps no narration on disk. `aula web` narrates a cue when it is needed, and the browser keeps the clock and the speech of the cues of the chosen video only while the page is open ([Web](./web.md)).

## Requirements

Narration needs only Node, and no API key. The first narration or clock downloads the weight file of aula-voice (about 34 MB) into the asset cache ([CLI](./cli.md#files)).

## Word timings

aula gives each word of a `say` a start time. The engine starts the move of each `say` on the first word of that `say`. The move takes the share of the `say` that its timing gives (`` `25%` ``), or its seconds (`` `3s` ``), and then the picture holds until the first word of the next `say`. When a move is longer than its `say`, the narration waits: aula puts silence into the audio before the next `say` (`withWaits` of `aula-voice`). A wait for the first word of a sentence goes at the start of the samples of that sentence, before its margin. So the silence never comes between a soft onset and its word ([#1084](https://github.com/lucasavila00/aula/issues/1084)). An `embed` clip goes there in the same way. Refer to [Chapters](./chapters.md#how-long-a-move-takes).

The word times come from these durations (`alignWords`). Each phoneme gets the frames of its own token. Kokoro's durations are one token late against its audio, so aula-voice learned durations that are corrected: the frames of each token hold its own sound, the first pad holds the silence before the speech, and the last pad the silence after it ([aula-voice#81](https://github.com/lucasavila00/aula-voice/issues/81): a forced aligner puts the words at these times).

The engine gives the narrator the words of each cue (`words` of a script cue), and the narrator gives the start of each word, in the same order (`starts`). The words come from one word splitter: `words` of `crates/aula-stage/src/text.rs`. A word is a run with no space. The narrator does not split the text. It joins the words with one space and phonemizes the whole cue in context, so the prosody is the prosody of the training data. Then it reads each word alone and aligns it to the spoken sounds (`alignWords`). A narrator that gives another number of starts than the words of the cue is an error.

The engine knows the words of each `say`: a `say` has no space at its start or end, and the `say`s of a cue are joined with one space. So the first word of `say` k is the number of words of the `say`s before it. The `say` starts at the start of that word. After the last word of the cue, it is the end of the speech. No word has a character place, so a character outside the Basic Multilingual Plane (an emoji, `𝑥`) does not move a word ([#488](https://github.com/lucasavila00/aula/issues/488)).

In the web app (`aula web` and a site), the browser's clock is the narrator's clock, and the clock of a cue is its speech, for every voice: the build asks the page for the speech of each cue (`portNarrator` of `packages/aula-player/src/narrator/port.ts`), makes the narration of the chapter from the clocks (`timeChapter`), and draws the chapter on it (`localVideos` of `packages/aula-project/src/videos.ts`). The page plays each cue sound at the place that the drawing gives it (`placeCues` and `cueSamples` of `aula-voice`). The estimate from the text (`estimateNarration`: 19.5 characters a second, the rate of the sound of aula-voice on the paragraphs of `projects/`; 15.7 for pt-BR and 15.6 for es-419, refer to [Languages](#languages); with the pause between sentences, and with no word times) is the length of a chapter that the build did not make. The build makes only the chapters near the position (refer to [The web app](./web.md)).

## Math

The text of `say` is the spoken text, and the narration reads it as it is (with the [pronunciation lexicon](#pronunciation), and the readings of `pronounce`). Write math as words ("P at time t", "return equals the final price over the first price, minus one"), and draw the formula with `m.MathTex` (refer to [API](./api.md#formulas)). A `say` with LaTeX (a backslash command such as `\frac`, or math between `$` signs) is an error, so the narrator never reads raw notation.

## Pronunciation

### Numbers, amounts, units and dates

One step of the engine writes numbers, amounts, units, dates, times, powers, symbols and file names as words, for each language, before every narrator (#1541): `spoken` of `crates/aula-voice-g2p/src/spoken/`. aula-voice phonemizes its words, and a Phonon voice gets them as its text (`plain` of a script cue), so no digit gets to a G2P or a voice, and two voices say the same words. The Phonon runtime reads no number: aula loads it with its rewrites for codes, emails, URLs and abbreviations only (`REWRITES` of `packages/aula-voice/src/phonon.ts`). A form of two written words with a sign before its number (`R$ 20`) gives all its words to the number, and none to the sign. Captions show the written text.

English keeps misaki's number words: four digits are a year (`2024` "twenty twenty four"), a number has no "and" (`1,024` "one thousand twenty four"), and a decimal is "point" and its digits (`3.5` "three point five"). A number with a leading zero is said digit by digit (`007` "zero zero seven"). The English rules:

- A unit after a number: `50 ms` "fifty milliseconds", `8GB` "eight gigabytes", `25°C` "twenty five degrees Celsius", `1 h` "one hour", `10 km/h` "ten kilometres per hour". Most units are words alone too (`in ms`, `the MB`). A unit that can be another word alone (`s`, `min`, `h`, `%`) is a unit only after a number. `s` joined to a number is a unit only after a decimal point (`0.8s`); `1990s` is "nineteen nineties".
- An amount: `$20` "twenty dollars", `£20` "twenty pounds", `$3.50` "three dollars and fifty cents", `$1.5M` and `$1.5 million` "one point five million dollars". A percent: `12%` "twelve percent". An ordinal: `3rd` "third".
- Maths: a power (`x²` "x squared", `10⁻³` "ten to the power of minus three"), a function of one letter (`f(x)` "f of x", `f'(x)` "f prime of x"), a factorial (`n!`), a proper fraction with a denominator up to 10 (`3/4` "three quarters"), and a size (`1920x1080` "nineteen twenty by ten eighty").
- A time (`9:30` "nine thirty", `9:00am` "nine AM", `14:00` "fourteen hundred"), a date in ISO form (`2026-12-02` "two December twenty twenty six"), and a number that ends in `.0` (`2.0` "two point oh"; misaki says "two"). A pair of numbers whose one part has a leading zero (`03/04`, `01/12`) is a date or a code, not a fraction: each digit is said as it is written, with "slash" between the two parts (`03/04` "zero three slash zero four").
- A file name (`join.onnx`, `package.json`, `Node.js`) is said with "dot" between its parts, and an extension (`.ts`, `.tar.gz`) with "dot" before it. Each part has two or more characters and a letter, so `e.g.` does not change. A dot at the end of a word is a full stop.
- A symbol alone, between spaces, is said as words: `=>` and `->` "arrow", `!=` "not equal to", `<` "less than", `≤` "less than or equal to", `#` "hash", `C#` "C sharp", and the maths symbols (`∑` "sum", `∂` "partial", `∈` "in", `∀` "for all").
- A number that no rule reads is its words, apart from the letters next to it: `v1.2` "v one point two", `1.0.0` "one point zero point zero".

### The lexicon

misaki reads some technical words badly. aula's pronunciation lexicon (`crates/aula-engine/src/lexicon.rs`) changes them in the words of the spoken step, before misaki reads the text, so the CLI and the browser say them the same. It has only pronunciations. Issue #460 has the method: a list of the words of aula's videos and of a programming, maths and science course, the phonemes of each, and a check of the audio with Whisper.

- A word of the table becomes misaki's inline form, `[word](/phonemes/)`. The match is the whole word. Most words match with any case (`ONNX`, `onnx`). Some match only in their case, because in another case they are other words (`MR` and `Mr`, `NaN` and `nan`, `OS` and `os`). The table has about 90 words: tool and file names (`YAML`, `Vite`, `README`, `stdout`), initialisms that misaki reads as a word or spells wrong (`IDE`, `AWS`, `GUID`, `IEEE`), maths functions (`sin`, `cos`, `sinh`, `sqrt`) and names (`Poisson`, `Leibniz`). A plural of a word that ends in a capital letter (`IDEs`) and a possessive (`JSON's`) are correct, and so are marks around the word (`(WASM)`, `“ONNX”`, `ONNX-based`). A word of the table after a hyphen (`wasm-bindgen`) is said as a separate word. A word joined to another word with a mark before it (`x(ONNX`, `a/ONNX`) stays as misaki reads it, because misaki puts the inline form on the wrong word there. A word of the table with a digit in it (`ipv4`) gets its inline form before the spoken step.

The G2P (`crates/aula-voice-g2p`) has one rule that misaki does not have: the past tense of a dictionary word with a doubled consonant (`capped`, `planned`) or with `-ied` (`carried`) is read from its stem and the ending, as misaki already does for `baked` and `picked`. misaki gives these to eSpeak NG, and `aula check` gave a note for each one. The words that the rule cannot reach (no dictionary has the stem) still go to the lexicon table.

A text that the step or the lexicon changes has one space between its words and round brackets in place of square ones, for the same reason. A text with nothing to change does not change. The parity test with Python misaki (`packages/aula-engine/test/phonemize.test.ts`) uses the engine's `misaki`, which has no spoken step and no lexicon.

A word keeps its place in the word timings: the narrator reads each word alone with the same step and lexicon. A word whose reading depends on the word before or after it (a unit after a number, the number of an amount) has another reading alone, and the alignment gives it the sounds of its words.

Write the word as it is in the code: the narration says it with the lexicon. When a new word is read badly in every video, add it to the table, with a comment that says how to say it and what misaki said. Its phonemes use misaki's symbols, and each symbol must be in Kokoro's token table (the Rust tests of `lexicon.rs` and `packages/aula-voice/test/phonemize.test.ts` check it). When a class of words is read badly (a symbol, a unit, a form of number), add a rule to the spoken step, not many words. The narrator reads phonemes, so a new word needs no new training.

### A reading that depends on the context

Some words have more than one reading, and only the context tells which one: `GB`, `sin`, `3:00`, `v1.2.3`, `*`, `read`. The lexicon gives each word one reading. To give one word another reading in one place, use `pronounce` in the `say` template ([#482](https://github.com/lucasavila00/aula/issues/482)):

```ts
say`The file is 4 ${pronounce("GB", { say: "gigabytes" })}.`,
say`Here ${pronounce("sin", { say: "sine" })} is a function.`,
say`The base class is ${pronounce("Mobject", { say: "M object", phonemes: { aula: "ˈɛm ˈɒbʤɪkt" } })}.`,
```

- The first argument is the written word. The word times, `aula timeline`, the captions of the exported MP4, and the captions in the web player show it. The narrator speaks the reading. Accessibility subtitles (the captions of the exported MP4 and the player captions) show the written words in sync with the sound; they are not storyboard text drawn on the picture. The text of a `say` that is the title or a heading is also on the screen as the title card, the chapter card and the docked heading.
- The second argument is the reading ([#1132](https://github.com/lucasavila00/aula/issues/1132)). It has two keys: `say`, plain text that every provider of voices reads (for `aula`, the lexicon and misaki read it), and `phonemes`, the phonemes of each provider that reads phonemes, keyed by the provider. Only `aula` reads phonemes: misaki's symbols (`A` = eɪ, `I` = aɪ, `Q` = əʊ, `W` = aʊ, `Y` = ɔɪ), as the lexicon and `aula tokens` write them. Phonon reads text. A provider says its phonemes, else the `say`, else the word as written. Give a `say`, `phonemes` or both; with `phonemes`, give a `say` too, so a Phonon voice says the word well.
- The written part is one word: no space, no square bracket, and no letter or digit joined to it. A mark before or after it is correct (`(GB)`, `GB,`). Its word time covers all of the reading.
- `aula check` gives an error when the written part is not one word, when a symbol of `phonemes` is not in Kokoro's token table, or when the reading of `aula` has no phonemes. A reading takes only the keys `say` and `phonemes`, it has one of them or both, and `phonemes` takes only the providers that read phonemes (`phonon` is an error). A `say` takes no other `${…}`: the source still shows the words that the narrator speaks.

Use `pronounce` only for a word whose reading changes with the context. `pronounce` goes in a `say`. Each text that the narrator speaks is a `say`: a `say` item, the `title` of `AulaVideo` and the `heading` of `AulaChapter` ([ADR 07](../adr/07-spoken-text-is-say.md)). So a `pronounce` goes in a title or a heading as in a `say` item:

```ts
import { AulaChapter, AulaVideo, paragraph, pronounce, say } from "@beff/aula";

const pipes = AulaChapter({
  id: "why-lead-pipes-failed",
  heading: say`Why ${pronounce("lead", { say: "led" })} pipes failed`,
  metaphor: "a pipe under a street",
  camera: "push-in",
  timeline: () => [paragraph(), say`The ${pronounce("lead", { say: "led" })} pipes are old.`],
});

export default AulaVideo({
  title: say`The ${pronounce("GB", { say: "Great Britain" })} story`,
  music: { seed: "the-gb-story" },
  chapters: [pipes],
});
```

The title card shows "The GB story", and the narrator says "The Great Britain story". The chapter card and the docked heading show "Why lead pipes failed", and the narrator says "Why led pipes failed". A `say` has the same rules in each place: one line, and no other `${…}` than `pronounce`. `aula check` gives the errors of a `pronounce` of the title or of a heading at the line of its `say`. A `show` or a `paragraph` is not a title or a heading: it does not compile, and it is an error when aula reads the video.

A word that has one reading in the whole video goes in the [video lexicon](#the-video-lexicon). A word that is read badly in every video goes in the lexicon.

How it works: a `say` keeps two texts. The written text is the text of the cue (`text` of a script cue): the word times and the script use it, and the cards show it for the title and a heading. The spoken text (`spoken` of a say) is the written text with each `pronounce` word in misaki's inline form, `[word](/phonemes/)`: its `aula` phonemes, else its `say`. A word whose reading has neither stays as written, and misaki reads it in its context. The `say` of each reading goes in `plain` of the say, one text for each word of the spoken text, and `readers` gives, for each word, the providers that have a reading. A `say` for `aula` becomes phonemes when the chapter is read (the lexicon, then misaki, and only the symbols of the token table), so the spoken text has one inline form for the one written word. The lexicon does not change a word that has an inline form. The engine splits the spoken text of each `say` into words (`words` of `crates/aula-stage/src/text.rs`), and an inline form is a part of one word, also when its phonemes have spaces. These are the words of the script cue (`words`), and the narrator speaks them. So written word i and spoken word i are one pair, and `chapter-narration` puts start i on written word i. A heading has its two texts in the chapter text (`heading` and `headingSpoken`), made with the code of a `say` row (`header` of the engine). The title has its parts in the video (`titleParts`), and `narrationScript` makes its two texts. The words of the title cue and of a heading cue are the words of their spoken text. `checkTitle` of `@beff/aula` gives the problems of the title, and `aula check` calls it once for the project.

Only `pronounce` and the video lexicon make the inline form. A `say` whose written text has the inline form (`[x](/y/)`) is an error of `aula check`: misaki would read `y` as phonemes and not say the text ([#492](https://github.com/lucasavila00/aula/issues/492)). Use `pronounce` to give a word a reading.

### The video lexicon

Some words have one reading in all of one video, but a different reading in another video: the name `aula`, an API name (`Mobject`, `addUpdater`), a person's name, or an abbreviation that means one thing in this video (`GB` for Great Britain). Put these words in the `narration.lexicon` of the theme of the video. Each key is a written word, and each value is its reading, as for `pronounce` ([#1132](https://github.com/lucasavila00/aula/issues/1132)): a `say` (plain text for every provider, which goes through aula's lexicon and misaki for `aula`), `phonemes` (for `aula`: phonemes of Kokoro's token table, as `aula tokens` shows them), or both. A provider says its phonemes, else the `say`, else the word as written.

```ts
import { AulaVideo, m, say } from "@beff/aula";
import { theme } from "example-kit"; // its lexicon has the Manim API names

export default AulaVideo({
  id: "inside-the-rust-engine",
  title: say`Inside the Rust Engine`,
  music: { seed: "inside-the-rust-engine" },
  theme: m.mergeTheme(theme, {
    narration: {
      lexicon: {
        aula: { say: "ow la", phonemes: { aula: "ˈWlə" } }, // "OW-la"
        GB: { say: "Great Britain" }, // in place of aula's reading, "gigabytes"
      },
    },
  }),
  chapters,
});
```

- **Where it applies.** Each word of every text that the narrator speaks: each `say` of every chapter, the title of the video and the heading of each chapter. The narrator speaks the reading. The word list and `aula timeline` show the written word, and so do the title card, the chapter cards and the docked heading. The written word keeps its word time, and its time covers all of the reading. The engine splits each `say` at the words of the lexicon (`Project::split` in `crates/aula-engine/src/lexicon.rs`), and each one is spoken in misaki's inline form, `[word](/phonemes/)`, as a `pronounce` word is. A heading is split when the chapter is read, as a `say` item is, and the title when the narration script (`narrationScript`) is made.
- **The match.** It is the match of aula's lexicon: the whole word, with marks around it (`(aula)`, `“aula”`) and a possessive (`aula's`). The case must be the same. One exception: a key that starts with a lowercase letter also matches the word with a capital first letter, for the start of a sentence (`aula` matches `Aula`). `Mobject` does not match `mobject` or `Mobjects`, and `GB` does not match `gb`.
- **The order.** For each word, the first that has it gives the reading: `pronounce` in the `say`, then the video lexicon, then aula's lexicon (its words and its rules), then misaki's dictionaries, and then eSpeak NG. The title and the headings have the same order.
- **Titles and headings.** A word of the title or of a heading that has one reading in all of the video goes in the video lexicon, as for a `say` item ([#491](https://github.com/lucasavila00/aula/issues/491)). When the word must have another reading only there, write the title or the heading as a `say` with `pronounce` (refer to [A reading that depends on the context](#a-reading-that-depends-on-the-context)).
- **Kits and series.** A kit gives its words in the lexicon of its part of a theme, and a series in its own part (refer to [Kits](./kits.md#lexicon)). The words add up: a word of the video replaces the same word of a series or of the kit.
- **The same in each place.** The CLI and the browser (`aula web`, a site) read the lexicon from the video module, so they give the same phonemes (`packages/dev-scripts/test/same-lexicon.test.ts`).
- **Plain data only.** The lexicon has words, not patterns or functions. A word whose reading changes with the context (a version string such as `v1.2.3`) uses `pronounce`. A class of words that all projects read badly (a unit, a form of number) gets a rule in aula's lexicon.

`aula check` gives an error at the `AulaVideo` call when a key of the lexicon is not one word (a space, a square bracket, or a mark at its start or end), when a reading has a key that is not `say` or `phonemes` (the provider tables of #1071 too), when it has no `say` and no phonemes, when a provider in `phonemes` does not read phonemes (`phonon`), when a `say` is empty, or when a phoneme is not in Kokoro's token table. A chapter leaves out the part of an entry with an error.

### Test a reading

`aula tokens <folder>` gives the phonemes that the narrator reads for a text, with the lexicon of the video of the folder (on a series, give `--video <id>`). Give it a word or a sentence as a JSON line on stdin:

```sh
echo '{"text": "I like aula."}' | pnpm aula tokens fixtures/video-lexicon
# {"batches":[{"phonemes":"ˌI lˈIk ˈWlə.","ids":[...]}]}
```

The `phonemes` are the reading of the narrator, with the video lexicon, aula's lexicon and misaki: compare them with the reading that you want, and change the lexicon or `pronounce` until they are correct. With no folder, the command does not use a video lexicon (refer to [`aula tokens`](./cli.md#tokens)). A `pronounce` in a `say` is not in the text: test its reading as a lexicon entry, or as the text of its `say` reading. To find the words to test, read the notes of `aula check` ([Words whose reading is not clear](#words-whose-reading-is-not-clear)).

### Words whose reading is not clear

The narrator reads each word, also when its reading can be wrong. `aula check` gives a note for each word of the narration (the title, the headings and each `say`) whose reading is not clear ([#495](https://github.com/lucasavila00/aula/issues/495)). A note is not an error and not a warning: the check passes, and the counts do not change. There are two kinds:

- **Unknown:** no dictionary has the word, so eSpeak NG guesses its phonemes: a name (`Kolmogorov`), a product (`Lottie`, `Manim`), or a code name with a part that is not a word (`rateFunc`). The note shows the phonemes of the guess. A word that eSpeak NG spells or that it reads from its parts (`Node.js`, `PyTorch`) is unknown too. A code name whose parts are all words (`addUpdater`) has no note: misaki reads its words.
- **Ambiguous:** the context decides the reading, and aula's lexicon gives the word one reading: `sin` ("sine") and `cos` ("koz"), `GB` alone ("gigabytes"; after a number it is the unit, with no note), `*` alone ("times") and a time with no "am" or "pm" (`3:00`, "three o'clock"). The note shows the words of that reading. The list is `ambiguous` in `crates/aula-engine/src/lexicon.rs`.

The same notes serve every language (#1462). A language with no ambiguous list and no dictionary in its pipe — pt-BR and es-419 today, where eSpeak NG reads each word by its rules — has no unknown or ambiguous notes to give, so `aula check` gives one **missing-data** note naming that (its word is the language), instead of no notes at all. The provider note below applies in every language.

```
note: "Lottie": no dictionary has it, and eSpeak NG says /lˈɒti/ (2 uses, the first at chapters/drawing.ts:172)
note: "GB": the context decides its reading, and the lexicon says "gigabytes" (1 use, at chapters/files.ts:40)
2 notes: a note is not an error. Give each word its reading with pronounce or in the video lexicon
```

Each word has one note for the video, at its first use, with the number of its uses. The place is the line of the paragraph or of the heading. A word at the start of a sentence (`Lottie`, `Vello`) and the same word in lower case are one word.

A word that `pronounce` or the video lexicon decides has no note. So to remove a note, give the word its reading:

- In the video lexicon, when the word has one reading in the whole video. When the reading of the note is correct, copy it, with a `say` for the voices that read text: `Lottie: { say: "lotty", phonemes: { aula: "lˈɒti" } }`. This entry tells the next reader that a person, or an agent, decided the reading.
- With `pronounce` at that use, when the reading changes with the context (`sin`, `3:00`, `*`).

A word whose reading has phonemes but no `say` gets a note too, in each run: Phonon reads text, so its voices say the word as written (`providerNotes` of `aula-video`):

```
note: "Felix": it has no reading for phonon, so the voices of phonon say it as written. Give its reading a say: { say: "…", phonemes: … } (1 use, at chapters/names.ts:12)
```

The notes come from the narration script (`wordNotes` of `aula-video`). The engine reads the words of each cue (`words` of a script cue) as the narrator does, and lists the words that go to eSpeak NG (`unknown_words` of `crates/aula-voice-g2p`). The phonemes do not change. The CLI and the browser read the same script, so they give the same notes (`packages/dev-scripts/test/same-lexicon.test.ts`).

## The music bed

A video can have a music bed under the narration. `music` is a required field of `AulaVideo`, with two forms:

```ts
AulaVideo({ title, music: { seed: "my-video" }, chapters }); // aula's music bed
AulaVideo({ title, music: false, chapters }); // no music
```

The music is not a setting of the video. aula has one library of music with two tracks, and each track has its own key, tempo and 4-chord cycle ([#1379](https://github.com/lucasavila00/aula/issues/1379)):

| Track | Key and chords | Tempo | Loop |
| --- | --- | --- | --- |
| `"major-125"` (the default) | F major, I–vi–IV–V (F, Dm, Bb, C) | 125 BPM | 16 bars, 30.72 s |
| `"minor-94"` | E minor, i–VI–III–VII (Em, C, G, D) | 93.75 BPM | 16 bars, 40.96 s |

The theme picks the track: `theme.music.track` ([Themes](./kits.md#themes)), `"major-125"` in `m.theme`. A kit, a series or a video sets it in its theme part, as any field of a theme: `theme: { music: { track: "minor-94" } }`. A track that aula does not have is the error `track-unknown` at the call that gives it. The track is fixed when the video is built: the player has no setting for it, and `aula site` bundles only the 4 stems of the bed of each video.

A bed is one take of each instrument of the track: a pulse, a piano, a pad and a bass. The seed picks the take of each instrument, and has no other meaning, so a change of the seed is safe: it gives another bed of the same track, and nothing else changes. Within one version of aula, the same seed and track give the same bed. A new version of aula, or a new library, can give another bed for the same seed. Give each video its own seed, for example the name of its folder, and set it when you make the video. A video has no levels, instruments or other settings of the music.

The instruments follow an arc across the chapters, with a planned rise in loudness ([#1381](https://github.com/lucasavila00/aula/issues/1381)). The position of a chapter is `index / (count - 1)`, where `index` is 0 for the title card and `count` is the number of chapters of the video, the title card included. The pad and the bass play in every chapter, the pulse plays from the position 0.25, and the piano plays from the position 0.5. A video of one chapter plays all four.

| `count` | Instruments of each chapter, from `index` 0 |
| --- | --- |
| 1 | all |
| 2 | pad+bass, all |
| 4 | pad+bass, pad+bass+pulse, all, all |
| 8 | pad+bass, pad+bass, pad+bass+pulse, pad+bass+pulse, all, all, all, all |

Each instrument keeps its level, its duck and the level of the bed in each set: no set gets more gain, so the loudness of the bed rises with the arc. The second half of a video sounds as it did before the arc, and the first half is 1.3 LU quieter at most.

| Set | Under speech | At full level |
| --- | --- | --- |
| pad+bass | about 35 LU under the narration | about 24.5 LU under |
| pad+bass+pulse | about 34.5 LU under | about 24 LU under |
| all four | about 34 LU under | about 23 LU under |

An instrument that enters comes in with the crossfade of 2 seconds between the two chapters, with no fade of its own: it is 6 dB down after 0.5 seconds, 3 dB down after 1 second, and at its level after 2 seconds. The loop starts again at the start of each chapter, so it enters on a bar line. The music of a chapter is a pure function of its timeline, its `index` and its `count`: a chapter that plays alone in the player has the music that it has in the whole video. The arc is not a setting, and `AulaVideo` has no field for it.

With the rules of [`@beff/aula-method`](./kits.md#editorial-rules) in the theme, `aula check` gives a warning when two videos that it checks have the same seed (`music-same-seed`) or get the same bed from two seeds (`music-same-bed`; the name of a bed starts with its track, `major-125: pulse-2 piano-0 …`, so two videos of two tracks never have the same bed). The warning names the videos and their seeds. To fix it, change the seed of one video (for example, add "-2"). It skips videos with `music: false`.

The music is quiet, and its volume changes slowly. A pure function of the timeline of each chapter gives its level:

- Under the speech of a paragraph or of a heading, and under a clip, the music is about 34 LU under the narration (EBU R128 loudness; the table above has the other sets). Each instrument goes down by its own duck: the pulse 14 dB, the piano 12 dB, the pad 11 dB and the bass 6 dB. The instruments in the voice band go down most, and the bass keeps the bed a bed.
- A pause shorter than 4 seconds between two speeches keeps the music down. So the music does not go up and down between sentences or between paragraphs. A heading and the paragraph after it are joined in the same way, so the music does not swell after a heading.
- In a longer pause, the music goes up to its full level: about 23 LU under the narration. The title card, with no speech near it, is at its full level, and 6 dB lower while the title is spoken. The title card is at the position 0 of the arc: it plays the pad and the bass, so it is 1.3 LU quieter than the full bed.
- The music goes down over 1 second, and is fully down at the first word. It stays down for 0.5 seconds after the speech, then goes up over 5 seconds. Both ramps follow the curve 3t² − 2t³ in decibels, so they start and end with no corner. A pause shorter than 6.5 seconds does not reach the full level.
- The bed always has a dip in the voice band: a peaking filter of −3 dB at 400 Hz (Q 0.7). In each 1/3-octave band of 250 Hz to 1 kHz, the voice is at least 28 dB over the music under speech, and at least 17 dB over it at full level.
- The bed is a loop of 35.84 seconds that joins with no gap. It starts again at the start of each chapter, and two chapters join with a crossfade of 2 seconds (equal power).
- It comes in over 4 seconds at the start of the video. It fades out over the last 5 seconds, and the fade starts after the last word.
- The whole mix (the narration and the music) is 2 dB lower than their own levels (`GAIN_DB` in `crates/aula-stage/src/mix.rs`). The balance does not change. The narrator speaks at about −20 LUFS, and its loud vowels have peaks up to +0.4 dBTP. With the gain, the true peak of a video is −1 dBTP or lower, and its loudness is about −22 LUFS. `packages/dev-scripts/test/true-peak.test.ts` checks the true peak of the whole audio of video 01.

These values are aula's, the same for every bed: a video cannot change them. The level of each instrument (`gainDb`) and the place of the arc where it enters (`enterAt`) are in the library (`MUSIC_LIBRARY` of `packages/aula-music/src/music.ts`), which the build gives the engine (`loadMusicBed(stems, mix)`; `Stem::enter` of `crates/aula-stage/src/music.rs` applies the arc). The level of the bed, the duck of each instrument, the card duck and the times of the duck are the mix of the bed: `MUSIC_MIX` of `packages/aula-music/src/music.ts`, which the build gives the engine (`loadMusicBed(stems, mix)`; the engine's `Mix::DEFAULT` has the same values). A person who watches can try another mix in the player's settings ([The settings](./web.md#the-settings)); `aula export` always uses `MUSIC_MIX`. `packages/dev-scripts/test/music-level.test.ts` measures the levels of each set, in each track, on a chapter of a real video. Each track has its own `gainDb` for each instrument: aula's level, plus the dB that the track's stems are under the RMS level of aula-ost's first track (their peaks are sharper, so they are quieter in their files), so the values above hold for each track. The engine makes the music (`crates/aula-stage/src/music.rs`) and mixes all the audio of a chapter (`crates/aula-stage/src/mix.rs`): the music and the speech of each cue, with every fade and duck. The audio of a chapter that is not the last is 2 seconds longer than the chapter: its music crossfades into the music of the next chapter. `aula export` and the web app mix each chapter with this one mixer, so they give the same samples (`packages/aula-project/test/mix-parity.test.ts`). The mix uses only addition, multiplication, division and square roots, with no random numbers: the same video gives the same bytes on each run. `aula export` joins the chapters (each tail on the start of the next chapter) and puts the audio into the AAC audio of the MP4. The web app plays the audio of each chapter as one buffer, and does no mixing. It loads the stems of the bed before the first play, and mixes a chapter again each time the narrator speaks one of its cues: the new audio takes the place of the old one with a short cross-fade, at the same place. The narration samples do not change. A video with `music: false` has only the narration, at the same gain.

The library is two tracks of [aula-ost](https://github.com/lucasavila00/aula-ost) v0.2.0: 32 stems (4 takes of 4 instruments in each track), each a WAV file (mono, 16-bit PCM, 24 kHz): 1.5 MB in `"major-125"` and 2.0 MB in `"minor-94"`. One bed is 4 stems, 5.9 MB or 7.9 MB. aula pins each file by its path, size and SHA-256 (`MUSIC_LIBRARY.tracks` of `packages/aula-music/src/music.ts`), loads it from `MUSIC_HOST`, downloads only the stems of the bed, and checks them. The music was made with Magenta RealTime 2 (Google), whose weights are under CC BY 4.0. The aula-ost repository has the generator, the licenses and the credit.

## Reproducibility

aula-voice gives the same samples and the same word times on each run (`packages/aula-cli/test/reproducibility.test.ts`): it has no noise input. The CLI and the browser run the same engine (`aula-voice`), so they give the same word times: `packages/dev-scripts/test/same-times.test.ts` checks it in CI, and keeps the word times as a snapshot.

The clock of a cue is the clock of its speech: for the same words, `time` and `speak` give the same number of samples and the same start for each word, exactly. They run the same code (`layout` of `packages/aula-voice/src/aula-voice.ts`), and `time` only leaves out the sound. The web app depends on it: it draws each chapter on the clocks, and plays the speeches at the places of the drawing. So it shows the pictures and plays the samples of `aula export`. The predicted clock (`predict`, #1362) is not the clock of the speech: it is close to it, so a finding of `check`, `timeline` or `preview` near a limit can move by the difference. Two checks keep it true:

- `packages/dev-scripts/test/clock-is-speech.test.ts` runs `time` and `speak` on each cue of each video of `fixtures/`, and compares the samples and the word starts. For each chapter, the narration on the clocks (`timeChapter`) must be the narration of the joined speeches (`joinChapter`). `pnpm test` runs it with the narration tests, and CI runs it.
- The build of the web app compares each speech with the clock of its cue. A difference is an error that stops the app, with the text of the cue. Text uses a font that aula includes (Nunito Sans), so the frames do not depend on the fonts of the machine.
