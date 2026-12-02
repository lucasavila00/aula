# Narration

aula speaks the script with one of two narrators. On Apple Silicon, the CLI uses [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M) v1.0 with the British English voice `bf_emma`, on MLX. On other machines (Linux, Intel Macs, Windows, CI), the CLI uses [tiny-voca](https://huggingface.co/n4ze3m/tiny-voca) with the American English male voice `M2`, on WebAssembly. The narration is the clock of the chapters.

## Narrators and backends

A narrator is a model and a voice. A backend is how it runs. Every narrator has its own clock (`time`: the word times, with no audio) and its own speech (`speak`), and each place picks the best backend of the narrator:

| Narrator | CLI | Browser |
| --- | --- | --- |
| Kokoro v1.0, `bf_emma` | Apple Silicon only. MLX, through the Python runner `narration/kokoro_mlx.py`. `time`: the model stops after its duration predictor. `speak`: the full model. | WebGPU, or the narration API of `aula web`. |
| [tiny-voca](https://huggingface.co/n4ze3m/tiny-voca), `M2` | Every machine. aula's engine (aula-tts, in the engine's WebAssembly component), in the CLI process (`createTinyVoca` of `@beff/aula-narration/node`). Its `time` asks the engine for the token lengths only. | The same engine, in a worker. |

The CLI has no native inference code. Kokoro runs in Python on MLX, and tiny-voca runs on aula's engine (`tts` of `@beff/aula`). tiny-voca's weight file is a release of aula-voice, pinned by URL and SHA-256.

All backends of one narrator give the same word times. `packages/dev-scripts/same-times.test.ts` proves it:

- tiny-voca: the CLI and the browser run the same model call (`@beff/aula-narration/wasm`). The test gives equal word times and lengths on the texts of the test. It runs in CI.
- Kokoro: on MLX, the durations of the clock, rounded to whole frames, are the durations of the speech. It runs only on Apple Silicon, so not in CI. WebGPU does not run in the test.

The CLI commands `preview`, `timeline` and `export` use the narrator of the machine: Kokoro on Apple Silicon, else tiny-voca. They have no narrator option. `check` uses no narrator: it needs no clock.

## The script

The narration speaks the title, then for each chapter its heading and its paragraphs. A paragraph is its `say` texts joined with one space. A heading without a final mark ends with a period.

aula keeps no narration on disk:

- `aula web` narrates a cue when it is needed. The browser keeps each narrated cue (in its origin private file system, keyed by the spoken text), so that you can go back and forth without a new narration. Refer to [Web](./web.md).

## Requirements

- The first narration or clock downloads the model files of the narrator into `~/.cache/aula/models/`: on Apple Silicon, Kokoro's MLX weights (approximately 310 MB), its tokenizer and its voice; elsewhere, tiny-voca (approximately 29 MB). `check` needs no narration and no clock. Refer to [CLI](./cli.md#files).
- On Apple Silicon, [uv](https://docs.astral.sh/uv/) is on the `PATH`, and uv can get Python 3.11 or later. aula does not install uv. On first use, uv makes the environment of the MLX model (MLX and mlx-audio).
- On other machines, narration needs only Node.

You need no API key.

## Word timings

aula gives each word of a `say` a start time. The engine starts the move of each `say` on the first word of that `say`. The move takes the share of the `say` that its timing gives (`` `25%` ``), or its seconds (`` `3s` ``), and then the picture holds until the first word of the next `say`. When a move is longer than its `say`, the narration waits: aula puts silence into the audio before the next `say` (`withWaits` of `@beff/aula-narration`). Refer to [Chapters](./chapters.md#how-long-a-move-takes).

`aula check` uses no clock. `aula preview` and `aula timeline` use the clock of the narrator (`time`), with no audio. Kokoro's clock is its duration predictor (the model without its audio decoder), on MLX: it gives the length of each phoneme, and aula gets the word times from these lengths, with the same lead-ins and pauses as the narration. tiny-voca's clock is its speech without the samples: the model is small, so its clock is the clock of its audio.

On the 94 cues of the real videos, the length of a cue on Kokoro's predicted clock differs from the real audio by median 0.08 seconds, maximum 0.30 seconds. The start of a word differs by median 0.04 seconds, maximum 0.35 seconds. The difference comes from the silence that the audio cuts at the edges of a cue. So a narration wait near 1 second can be a warning in `preview` and not in the real audio, or the opposite.

With the narrator of the `aula web` server, the page uses the clock of that narrator (`POST /time`) for a chapter until its audio is ready. A narrator that runs in the browser (Kokoro on WebGPU, tiny-voca) has no predictor: until a chapter is narrated, the page uses an estimate of approximately 17 characters a second, only for the length of the timeline. Each narrator gives its own clock (`Narrator.time`).

## Math

The text of `say` is the spoken text, and the narration reads it as it is. Write math as words ("P at time t", "return equals the final price over the first price, minus one"), and draw the formula with `m.MathTex` (refer to [API](./api.md#formulas)). A `say` with LaTeX (a backslash command such as `\frac`, or math between `$` signs) is an error, so Kokoro never reads raw notation.

## Reproducibility

tiny-voca gives the same word times and the same length on each run (`packages/aula-cli-src/src/reproducibility.test.ts`). It makes its own noise signal, so the samples differ a little. Refer to [Development](./development.md#the-narration). Text uses a font that aula includes (Nunito Sans), so the frames do not depend on the fonts of the machine.

## Locks

The narration is a heavy job. It waits for the host-wide heavy lock (`~/.cache/aula/heavy.lock`), so one narration or render runs on the machine at a time. Refer to [CLI](./cli.md#locks).
