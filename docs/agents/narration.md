# Narration

aula speaks the script with one narrator: [tiny-voca](https://huggingface.co/n4ze3m/tiny-voca) with the American English male voice `M2`, on WebAssembly, on every machine. The narration is the clock of the chapters. Later, the narrator of [aula-voice](https://github.com/lucasavila00/aula-voice) takes its place ([#434](https://github.com/lucasavila00/aula/issues/434)).

## Narrators and backends

A narrator is a model and a voice. A backend is how it runs. A narrator has its own clock (`time`: the word times, with no audio) and its own speech (`speak`). tiny-voca has these backends:

| Place | Backend |
| --- | --- |
| CLI | aula's engine (aula-tts, in the engine's WebAssembly component), in the CLI process (`createTinyVoca` of `@beff/aula-narration/node`). Its `time` asks the engine for the token lengths only. |
| `aula web` | The narration API of the server: the CLI's narrator. |
| Pages build | The same engine, in a worker of the page. |

The CLI has no native inference code. tiny-voca runs on aula's engine (`tts` of `@beff/aula`). tiny-voca's weight file is a release of aula-voice, pinned by URL and SHA-256.

All backends give the same word times. `packages/dev-scripts/same-times.test.ts` proves it: the CLI and the browser run the same engine (`@beff/aula-narration/tts`), and the test gives equal word times and lengths on the texts of the test, equal to the golden times. It runs in CI.

The CLI commands `preview`, `timeline` and `export` use this narrator. They have no narrator option. `check` uses no narrator: it needs no clock.

## The script

The narration speaks the title, then for each chapter its heading and its paragraphs. A paragraph is its `say` texts joined with one space. A heading without a final mark ends with a period.

aula keeps no narration on disk:

- `aula web` narrates a cue when it is needed. The browser keeps each narrated cue (in its origin private file system, keyed by the spoken text), so that you can go back and forth without a new narration. Refer to [Web](./web.md).

## Requirements

- The first narration or clock downloads the model files of tiny-voca (approximately 29 MB) into `~/.cache/aula/models/`. `check` needs no narration and no clock. Refer to [CLI](./cli.md#files).
- Narration needs only Node.

You need no API key.

## Word timings

aula gives each word of a `say` a start time. The engine starts the move of each `say` on the first word of that `say`. The move takes the share of the `say` that its timing gives (`` `25%` ``), or its seconds (`` `3s` ``), and then the picture holds until the first word of the next `say`. When a move is longer than its `say`, the narration waits: aula puts silence into the audio before the next `say` (`withWaits` of `@beff/aula-narration`). Refer to [Chapters](./chapters.md#how-long-a-move-takes).

`aula check` uses no clock. `aula preview` and `aula timeline` use the clock of the narrator (`time`), with no audio. tiny-voca's clock is its speech without the samples: the model is small, so its clock is the clock of its audio.

In `aula web`, the page uses the clock of the server's narrator (`POST /time`) for a chapter until its audio is ready. In the Pages build, the narrator runs in the browser and has no clock of its own: until a chapter is narrated, the page uses an estimate of approximately 17 characters a second, only for the length of the timeline.

## Math

The text of `say` is the spoken text, and the narration reads it as it is. Write math as words ("P at time t", "return equals the final price over the first price, minus one"), and draw the formula with `m.MathTex` (refer to [API](./api.md#formulas)). A `say` with LaTeX (a backslash command such as `\frac`, or math between `$` signs) is an error, so the narrator never reads raw notation.

## Reproducibility

tiny-voca gives the same word times and the same length on each run (`packages/aula-cli-src/src/reproducibility.test.ts`). It makes its own noise signal, so the samples differ a little. Refer to [Development](./development.md#the-narration). Text uses a font that aula includes (Nunito Sans), so the frames do not depend on the fonts of the machine.

## Locks

The narration is a heavy job. It waits for the host-wide heavy lock (`~/.cache/aula/heavy.lock`), so one narration or render runs on the machine at a time. Refer to [CLI](./cli.md#locks).
