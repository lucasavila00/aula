# ADR 38: aula's asset host is append-only, with one manifest

## Decision

aula downloads its large files (voice weights, models, music stems) from one asset host. For aula, the host is only a CDN at one URL: aula knows nothing of how it stores the files. aula needs one thing from it: each file is written one time and never changed or deleted.

This host is not the storage of an aula-cloud install, which has its own rule ([ADR 46](46-cloud-server.md#a-file-never-changes)).

- **One URL shape.** A CDN file is at `<origin>/aula-cdn/<key>`. The origin is aula's host, or the `cloud` of `aula.json` for an aula-cloud install. The `key` is `<prefix><name>-<hash>.<ext>`, or `<prefix><name>-<hash>` for a file with no extension. `aula build --copy-cdn` copies a file to `aula-cdn/<key>`.
- **A key names its content.** The `<hash>` is the first 8 hex digits of the SHA-256 of the file. A new version of a file (new weights, new stems) is a new file with a new key.
- **A write never replaces.** An upload fails when the key exists.
- **Nothing deletes.** No script, workflow or person deletes a file of the host. A file that no aula names any more stays.
- **Served as immutable.** Each file is served with `Cache-Control: public, max-age=31536000, immutable` ([ADR 44](44-each-name-has-a-hash.md)).

- **One manifest.** `crates/aula-cdn/hosted.tsv` lists every file of the host, with its source and the way to make it again. The sections below say how it is read, checked and changed.

## Why

A released aula, a site and a video pin the files they use by SHA-256. A file that never changes and never goes away keeps every one of them working, and can be cached anywhere with no check.

The 8 digits give each content its own name. They do not check the bytes: after each download, aula checks the full SHA-256.

No delete means no decision about which old aula is still in use, and no broken video after a wrong one.

The host grows with each new file. Correct a mistake by publishing a new key. Keep the existing file available to releases that pin it.

## The manifest

`crates/aula-cdn/hosted.tsv` has one row for each object of the bucket, sorted by key. It is the one list of the files of the host.

| Column | What it holds |
| --- | --- |
| `key` | The key of the object in the bucket. |
| `sha256`, `bytes` | The SHA-256 and the size of the bytes. |
| `type` | The `Content-Type` of the object. |
| `license` | The license of the file (SPDX). |
| `source` | Where the same bytes come from: a URL, a file of this repository (`repo:<path>`), or a recipe of this page (`recipe:<name>`). |
| `role` | `engine`: a registry of `crates/aula-site` names the file. `notice`: nothing loads it (a license file, a notice, `voices.jsonl`). |

The manifest is append-only: a row is added, and no row is removed. Only a `role` changes: to `notice`, when no registry names the file any more. An object of the bucket whose key has another shape keeps its row for the bucket checks, and no registry names it.

### The licenses

Each license text and each notice is one time below the prefix of the files that it is for, with its own hash. The `license` column of a file gives its texts:

| Files | `license` | License text | Notice |
| --- | --- | --- | --- |
| `aula-models/phonon/` | `Apache-2.0` | `LICENSE-<hash>` | `NOTICE-<hash>` |
| `aula-models/phonon/` | `CC-BY-NC-4.0` | `LICENSE-CC-BY-NC-4.0-<hash>` | `NOTICE-CC-BY-NC-4.0-<hash>` |
| `aula-models/spacy/<model>-3.8.0/` | The license of the model | `LICENSE-<hash>`, and `LICENSES_SOURCES-<hash>` for its training data | `NOTICE-<hash>` |
| `aula-ost/stems/` | `Apache-2.0` | `LICENSE-<hash>` | `NOTICE-<hash>` |
| `aula-voice/models/<family>/` | `Apache-2.0` | `LICENSE-<hash>` | `NOTICE-<hash>` |

A site with copies of the CDN files has the three texts of each tagger that it copies.

### Readers and checks

The [manifest build](../../crates/aula-cdn/build.rs) validates the columns, key order and file identities. It generates the table of the files for `hosted`, and the table of the SHA-256 of each key for `hosted_sha256`: the server of aula-cloud checks a file with it before it stores the file. The [site registries](../../crates/aula-site/src/) name their files by SHA-256. A pin without an `engine` row fails to compile. The site tests check that each active engine file has a user.

The engine exposes `HOSTED_ORIGIN` through `hosted-origin` in the site interface. The [repository checks](../../crates/aula-cdn/tests/one_place.rs) limit where the host name, keys and hashes can appear. This keeps a copy in a caller from drifting away from the registry.

The [asset tool](../../crates/aula-cdn/README.md) checks both the bucket inventory and the bytes served to the public. The [hosted workflow](../../.github/workflows/hosted.yml) runs the public check without bucket credentials.

## Add or change a file

1. Get the bytes from the source below and record the SHA-256 and size.
2. Add its row to the manifest at `aula-cdn/<key>`. A new version of a file is a new row: a key never gets other bytes. Put the file in the asset cache at `<sha256>/<name>-<hash>.<ext>`: the full SHA-256, then the name of the key. For a URL or repository source, run `cargo run -p aula-cdn -- fetch` after adding the row.
3. Name it in its registry file with `hosted("<sha256>")`. For a voice, run `node packages/dev-scripts/phonon-voices.ts`.
4. Run `cargo run -p aula-cdn -- upload`. It is the only way to write to the bucket. It uploads each row that the bucket does not have, with its type and an immutable `Cache-Control`, and never changes or deletes an object. It needs the rclone remote `r2-assets` with a key of the bucket. No key is in CI, in the repository or in a doc.
5. Run `gh workflow run hosted.yml`.

### The sources

#### Phonon (`aula-models/phonon/`)

The weights, the tokenizer and the config of Phonon 31M (English, Apache-2.0) and of Phonon 40M (Portuguese and Spanish, CC BY-NC 4.0), the file of each voice, and `voices.jsonl`, the catalogue of the voices. Each row has a Hugging Face URL that is pinned by commit. The license files and the notices are the Apache-2.0 license of Phonon 31M, `packages/dev-scripts/phonon/LICENSE-CC-BY-NC-4.0`, and the two notices `NOTICE-<hash>` and `NOTICE-CC-BY-NC-4.0-<hash>` of `packages/dev-scripts/phonon/`. A notice gives the name of its license file, so a new license file needs a new notice.

#### The English G2P (`aula-models/g2p/`)

The model file `g2p_en-<hash>.safetensors` (about 5.5 MB, fp16, CC BY-SA 4.0). It is an asset of the G2P release of [aula-voice](https://github.com/lucasavila00/aula-voice) with the same bytes. Its `NOTICE` is `crates/aula-voice-g2p/NOTICE-g2p_en`. Its license text is that of the pt-BR tagger, which is the same file.

#### The taggers (`aula-models/spacy/<model>-3.8.0/`)

`recipe:tagger`. The weights and the labels of spaCy's `pt_core_news_sm` 3.8.0 (CC BY-SA 4.0) and `es_core_news_sm` 3.8.0 (GPL-3.0). In `crates/aula-voice-g2p`:

```bash
uv run --frozen --project tools python -I tools/export_tagger.py pt_core_news_sm data
uv run --frozen --project tools python -I tools/export_tagger.py es_core_news_sm data
```

`tools/uv.lock` pins the models. `LICENSE` and `LICENSES_SOURCES` are the files of the same name in the folder of the model package that uv installs (`<model>/<model>-3.8.0/`). The `NOTICE` of each model is `crates/aula-voice-g2p/NOTICE-<model>`.

#### aula-voice (`aula-voice/models/<family>/`)

The weight file `aula-voice-<hash>.avw` (AVW2, about 20.3 MB) of each aula voice, with its `LICENSE` and `NOTICE`. Each is an asset of the model release of [aula-voice](https://github.com/lucasavila00/aula-voice) with the same bytes:

| Voice | Language | Family | Release |
| --- | --- | --- | --- |
| `aula/george` | en | `aula-voice-george` | `v0.0.3-george` |
| `aula/dora-pt` | pt-BR | `aula-voice-pt-br` | `v0.0.1-pt-br` |
| `aula/dora-es` | es | `aula-voice-es-419` | `v0.0.2-es-419` |

To make it again: give `model.safetensors` and `config.json` of the release to `weight-file` of the engine (the float32 AVW2 file), then in aula-voice run `uv run --frozen python -m aula_voice.avw2 IN OUT` (`src/aula_voice/avw2.py`).

#### The music stems (`aula-ost/stems/`)

The 48 stems of the 3 tracks, with `LICENSE` and `NOTICE` (Apache-2.0). Each is an asset of the release [`v0.2.0` of aula-ost](https://github.com/lucasavila00/aula-ost/releases/tag/v0.2.0), with the same bytes. The name of a stem on the host starts with its track; the release has the stems of `major-107` with no track in the name (`pad-0.wav`). `python -m aula_ost.build` at the commit of that release made them. The generator does not give the same bytes each time, so the release is the record.
