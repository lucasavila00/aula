# ADR 03: Voices and word times

Each language has a default aula voice in the [registry](../../crates/aula-site/src/voices.rs). A local voice has a stable `aula/<voice>` or `phonon/<voice>` id. A change of weights needs a new id. The [asset host](38-asset-host.md) keeps the pinned files available to released players. The id of a cloud voice is `cloud-` before the id of the local voice. See [ADR 22](22-the-narrator-is-a-late-decision.md) for narrator selection.

## Timing

Give each voice one complete sentence per call. Splitting inside a sentence can change the reading. With one sentence per call, aula can apply the sentence pause and align the start of each sentence independently.

Use the durations of aula-voice to place each word. For a voice that gives only audio, [align its sound](../../packages/aula-voice/src/warped.ts) with the sound of the same sentence from aula-voice by dynamic time warping. Each sentence has its own anchors and normalization. A long pause or an alignment error in one sentence cannot move the words of the next. This costs a reference reading but needs no alignment model.

Local voices use fixed settings and seeds. A remote provider can return different samples on two calls. The host [keeps the samples and word times together](32-cloud-narration-made-once-kept-by-cue.md).
