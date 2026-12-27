# ADR 03: Voices and word times

Each language has one voice that aula itself speaks: its default voice in the [registry](../../crates/aula-site/src/voices.rs). The speech server of an install speaks each other voice. A voice has one stable id, `<family>/<speaker>`, no matter [who speaks it](../contracts/voices.md). The id stays when the weights change: a person then adds 1 to the [cache number](59-speech-is-one-sentence.md#the-cache-number) of the voice. The [asset host](38-asset-host.md) keeps the pinned files available to released players. See [ADR 22](22-the-narrator-is-a-late-decision.md) for narrator selection.

## Timing

Give each voice one complete sentence per call. Splitting inside a sentence can change the reading. [The stored unit of speech is the same sentence](59-speech-is-one-sentence.md): the engine adds the pauses later, so a pause cannot change a sound or the time of a word in its sentence.

Use the durations of aula-voice to place each word. For a voice that gives only audio, [align its sound](../../crates/aula-narration/src/speech.rs) with the sound of the same sentence from aula-voice by dynamic time warping. Each sentence has its own anchors and normalization. A long pause or an alignment error in one sentence cannot move the words of the next. This costs a reference reading but needs no alignment model.

The engine uses fixed settings and seeds. A speech server can return different samples on two calls. The host [keeps the samples and word times together](32-the-host-makes-the-speech-once.md).
