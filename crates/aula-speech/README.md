# aula-speech

<!-- cargo-rdme start -->

The voices of aula in native code ([ADR 21](../../docs/adr/21-every-boundary-is-chosen.md)): their models, the speech and
the times of a sentence, and the file that keeps the speech in the asset cache.

It is a separate crate because two programs speak: the `aula` program (`crates/aula-runtime`), and the git + build server of
aula-cloud (`crates/aula-cloud-git-build`), which does not have the runtime of the commands. So a sentence has the same
samples and the same file in the two.

It starts no thread, gets no file from the network, and does not decide how many sentences run at the same time. The
caller does this:

1. It gets `g2p_file` and `weight_file` of the language, and puts them in the asset cache.
2. It keeps one `Models`. The first sentence reads a model, and all the sentences of the process use the same weights. Each
   sentence that runs at the same time as another one has a work space of its own.
3. It calls `Voice::speech` for each sentence, with `SENTENCE_MEMORY` of free memory.

<!-- cargo-rdme end -->
