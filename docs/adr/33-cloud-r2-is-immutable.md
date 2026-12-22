# ADR 33: R2 objects are immutable

Every Worker write uses [the same condition](../../packages/aula-cloud-worker/src/r2.ts), `If-None-Match: *`. The first write wins. A retry or archive leaves existing objects intact. This keeps cached bytes consistent with R2 and preserves links without having to track every reference.

| What identifies the object | Examples |
| --- | --- |
| The bytes | Player files under `npm/blobs/`, [CDN copies](38-asset-host.md) under `cdn/`, and the thumbnails of each repository under `stills/` |
| The inputs | A player's file list identifies its manifest. The [cue key and voice](32-cloud-narration-made-once-kept-by-cue.md) identify a narration result. The manifests of a commit and the image of the Container identify the [packages](../contracts/stored-data.md#the-packages) of a repository under `packages/`. |
| The pipeline | Build results and snapshots under `pipelines/`, and site archives and records under `sites/` |

A new pipeline can build the same commit with a different result. Its pipeline id separates those writes while identical files and cues can be shared. Storage grows as the install accepts new objects.

[Git](31-cloud-git-is-the-only-ledger.md) owns branch heads and D1 tracks [pipeline state](39-cloud-pipeline-states.md). The host can change which result it serves without replacing an object. [Access checks](25-cloud-visibility.md) apply independently of the storage key.
