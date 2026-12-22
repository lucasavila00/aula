# aula-cloud

<!-- cargo-rdme start -->

The cloud component: everything that the aula-cloud Worker needs of the engine, and nothing
else. It is the world `cloud` of `crates/aula-engine/wit/engine.wit`: the diff of two
snapshots (`diff-snapshots`), the text of each sentence of a cue (`sentence-texts`), the origin
of aula's host (`hosted-origin`), the SHA-256 of a file of the host (`hosted-sha256`) and the
`Cache-Control` of an answer (`cache-control`). The Vite builds of the web apps name their files
with it too (`named-files`), with no engine.

It is a separate crate so that the Worker loads only this Rust, not the whole engine. It calls
the same Rust functions as the engine (`aula-site`, `aula-script`): aula has one implementation
of each. A new need of the Worker is a new function of the world `cloud`.

<!-- cargo-rdme end -->
