# ADR 36: One contract for building and playing a site

The host and the aula version pinned by a repository can update independently. Both directions must work within a contract. The host can serve a site with its own player even when other sites use different aula versions.

The [build and play contract](../contracts/build-play.md) covers the exchanges between the host, CLI and player. This includes site metadata, [narration](32-cloud-narration-made-once-kept-by-cue.md), host data and the start message for the lite player. Internal storage and [build states](39-cloud-build-states.md) belong to the host.

The contract is of aula, and a host follows it. Its records are Rust types in [`crates/aula-contract`](../../crates/aula-contract), the one source of both sides: `pnpm install` writes them as TypeScript, with their parsers, for the CLI and the player.

The metadata of a build has a contract number. The [host](../../crates/aula-cloud-build/src/metadata.rs) checks it first: a mismatch fails the build with a diagnostic and a fix.

What a player and its host exchange has no number. A built player cannot change, so a mismatch has no fix. The [rule for a change](../contracts/build-play.md#what-can-change) takes the place of the number.
