# ADR 36: One contract for building and playing a site

The host and the aula version pinned by a repository can update independently. Both directions must work within a contract. The host can serve a site with its own player even when other sites use different aula versions.

The [build and play contract](../contracts/build-play.md) covers the exchanges between the host, CLI and player. This includes site metadata, [narration](32-cloud-narration-made-once-kept-by-cue.md), host data and the start message for the lite player. Internal storage and [pipeline steps](39-cloud-pipeline-states.md) belong to the host.

Each [reader](../../packages/aula-cloud-core/src/contract.ts) checks the contract number before interpreting the record. A mismatch fails with a diagnostic and a fix. Matching the contract lets a host support multiple releases without guessing the format from the package version.

The [cloud tests](../../packages/web-tests/tests/cloud.spec.ts) exercise the first and last released aula of each listed contract against the current Worker. The [release script](../../packages/dev-scripts/contract-aula.ts) maintains those endpoints.
