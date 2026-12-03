# Narration

aula speaks the script with one narrator: [aula-voice](https://github.com/lucasavila00/aula-voice), on WebAssembly, on every machine. The narration is the clock of the chapters.

aula-voice is Kokoro v1.0's British English female voice `bf_emma`, distilled into a small model (approximately 8.4 million parameters, 24 kHz). It has a transformer body (a text encoder, a duration predictor and frame transformers) and a Vocos-style sound head (ConvNeXt blocks and an inverse STFT). It gives a duration for each token, and it has no noise input, so the same text gives the same audio. It reads the tokens of `aula tokens`: misaki's British G2P (in the engine) and Kokoro's token table. The model, its sources, its training data and their licenses are in the release [v0.1.1](https://github.com/lucasavila00/aula-voice/releases/tag/v0.1.1) and its [model card](https://github.com/lucasavila00/aula-voice/releases/download/v0.1.1/MODEL_CARD.md).

## Narrators and backends

A narrator is a model and a voice. A backend is how it runs. A narrator has its own clock (`time`: the word times, with no audio) and its own speech (`speak`). aula-voice has these backends:

| Place | Backend |
| --- | --- |
| CLI | aula's engine (aula-tts, in the engine's WebAssembly component), in the CLI process (`createAulaVoice` of `@beff/aula-narration/node`). Its `time` asks the engine for the token lengths only. |
| `aula web` | The narration API of the server: the CLI's narrator. |
| Pages build | The same engine, in a worker of the page. |

The CLI has no native inference code. aula-voice runs on aula's engine (`tts` of `@beff/aula`). The release [v0.1.1](https://github.com/lucasavila00/aula-voice/releases/tag/v0.1.1) of aula-voice has the raw model: `model.safetensors` (the float32 weights by their PyTorch names) and `config.json` (the settings and the vowel ids). aula pins both by URL, size and SHA-256 (`AULA_VOICE_FILES`). aula makes the engine's weight file (`.avw`) from them (`studentWeightFile` of `avw.ts`, a port of aula-voice's `engine_weights.py`), and checks its SHA-256 too (`AULA_VOICE_WEIGHTS`): the conversion gives the same bytes on every machine. The CLI makes it on first use. The npm package of the CLI has no model file: `aula web` serves the weight file of the model cache to its page. The Pages build makes the file and puts it in the site.

No training clip is longer than 15 seconds. So the narrator cuts the phonemes of a cue into calls of at most 250 tokens (about 15 seconds), at a sentence, a clause or a word (`splitPhonemes`). It cuts the frames of the pad tokens at the two ends of each call (it keeps the last 200 ms of the first pad: the model starts the first sound a little before that pad ends), and puts the pause of the last mark (0.25 second after a sentence, 0.1 second after a clause) between two calls.

All backends give the same word times. `packages/dev-scripts/same-times.test.ts` proves it: the CLI and the browser run the same engine (`@beff/aula-narration/tts`), and the test gives equal word times and lengths on the texts of the test, and keeps them as a snapshot. It runs in CI.

The CLI commands `preview`, `timeline` and `export` use this narrator. They have no narrator option. `check` uses no narrator: it needs no clock.

## The script

The narration speaks the title, then for each chapter its heading and its paragraphs. A paragraph is its `say` texts joined with one space. A heading without a final mark ends with a period.

aula keeps no narration on disk:

- `aula web` narrates a cue when it is needed. The browser keeps no narration either. Refer to [Web](./web.md).

## Requirements

- The first narration or clock downloads the raw model of aula-voice (approximately 34 MB) into `~/.cache/aula/models/aula-voice/`, and makes the weight file there. `check` needs no narration and no clock. Refer to [CLI](./cli.md#files).
- Narration needs only Node.

You need no API key.

## Word timings

aula gives each word of a `say` a start time. The engine starts the move of each `say` on the first word of that `say`. The move takes the share of the `say` that its timing gives (`` `25%` ``), or its seconds (`` `3s` ``), and then the picture holds until the first word of the next `say`. When a move is longer than its `say`, the narration waits: aula puts silence into the audio before the next `say` (`withWaits` of `@beff/aula-narration`). Refer to [Chapters](./chapters.md#how-long-a-move-takes).

`aula check` uses no clock. `aula preview` and `aula timeline` use the clock of the narrator (`time`), with no audio. aula-voice's clock is its speech without the samples: the engine gives the duration of each token without the sound head, so its clock is the clock of its audio. The word times come from these durations (`alignWords`).

In `aula web`, the page uses the clock of the server's narrator (`POST /time`) for a chapter until its audio is ready. In the Pages build, the narrator runs in the browser and has no clock of its own: until a chapter is narrated, the page uses an estimate of approximately 17 characters a second, only for the length of the timeline.

## Math

The text of `say` is the spoken text, and the narration reads it as it is. Write math as words ("P at time t", "return equals the final price over the first price, minus one"), and draw the formula with `m.MathTex` (refer to [API](./api.md#formulas)). A `say` with LaTeX (a backslash command such as `\frac`, or math between `$` signs) is an error, so the narrator never reads raw notation.

## Pronunciation

misaki reads some technical words badly. aula's pronunciation lexicon (`crates/aula-wasm/src/lexicon.rs`) changes them before misaki reads the text, so the CLI and the browser say them the same:

- A word of the table becomes misaki's inline form, `[word](/phonemes/)`. The match is the whole word, with any case (`ONNX`, `onnx`). The table has `CUDA`, `esbuild`, `JSON`, `kHz`, `Kokoro`, `ONNX`, `rustc` and `WASM`. A possessive (`JSON's`) and marks around the word (`(WASM)`, `“ONNX”`, `ONNX-based`) are correct. A word joined to another word with a mark before it (`x(ONNX`, `a/ONNX`) stays as misaki reads it, because misaki puts the inline form on the wrong word there.
- A file name (`join.onnx`, `package.json`, `Node.js`) is said with "dot" between its parts. Each part has two or more characters and a letter, so `e.g.` and `3.5` do not change. A dot at the end of a word is a full stop.

A text that the lexicon changes has one space between its words and round brackets in place of square ones, for the same reason. A text with no word of the lexicon does not change. `phonemize` of `@beff/aula/text` gives the phonemes with the lexicon. The parity test with Python misaki (`packages/aula/src/phonemize.test.ts`) uses the engine's `misaki`, which has no lexicon.

Write the word as it is in the code: the narration says it with the lexicon. When a new word is read badly, add it to the table. Its phonemes use misaki's symbols, and each symbol must be in Kokoro's token table (`packages/aula-narration/src/phonemize.test.ts` checks it). The narrator reads phonemes, so a new word needs no new training.

## Reproducibility

aula-voice gives the same samples and the same word times on each run (`packages/aula-cli-src/src/reproducibility.test.ts`): it has no noise input. Refer to [Development](./development.md#the-narration). Text uses a font that aula includes (Nunito Sans), so the frames do not depend on the fonts of the machine.

## Locks

The narration is a heavy job. It waits for the host-wide heavy lock (`~/.cache/aula/heavy.lock`), so one narration or render runs on the machine at a time. Refer to [CLI](./cli.md#locks).
