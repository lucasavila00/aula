# Narration

`aula render` and `aula web` speak the script with [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M) v1.0 and the British English voice `bf_emma`. The narration is the clock of the chapters.

## The script

The narration speaks the title, then for each chapter its heading and its paragraphs. A paragraph is its `say` texts joined with one space. A heading without a final mark ends with a period.

aula keeps no narration on disk:

- `aula render` narrates in its own run, and deletes the audio when it ends.
- `aula web` narrates a chapter when it is needed. The browser keeps each narrated chapter (in its origin private file system, keyed by the spoken text), so that you can go back and forth without a new narration. Refer to [Web](./web.md).

## Requirements

- The first narration downloads the Kokoro model files into the `models/` folder of aula's cache folder. Refer to [CLI](./cli.md#files).
- On Apple Silicon, [uv](https://docs.astral.sh/uv/) is on the `PATH`, and uv can get Python 3.11 or later. aula does not install uv. On first use, uv makes the environment of the MLX model.
- On other machines, narration needs only Node.

You need no API key.

## Word timings

aula gives each word of a `say` a start time. The engine starts the move of each `say` on the first word of that `say`. Refer to [Chapters](./chapters.md#timing-on-spoken-words).

`aula check`, `aula preview` and `aula timeline` estimate the word times from the text, at approximately 17 characters a second, with the same lead-ins and pauses as the narration. `aula web` uses the estimate until a chapter is narrated. The pacing rules of `check` are approximate, so the estimate is sufficient for them.

## Math

The text of `say` is the spoken text, and the narration reads it as it is. Write math as words ("P at time t", "return equals the final price over the first price, minus one"), and draw the formula with `m.MathTex` (refer to [API](./api.md#formulas)). A `say` with LaTeX (a backslash command such as `\frac`, or math between `$` signs) is an error, so Kokoro never reads raw notation.

## Reproducibility

The CPU narration gives the same audio and word times on each run on one machine. Refer to [Development](./development.md#the-narration). Text uses a font that aula includes (Nunito Sans), so the frames do not depend on the fonts of the machine.

## Locks

The narration is a heavy job. It waits for the host-wide heavy lock (`~/.cache/aula/heavy.lock`), so one narration or render runs on the machine at a time. Refer to [CLI](./cli.md#locks).
