# aula's host

aula's host serves every file that a video loads from outside its packages: the weight files of aula-voice, the Phonon models and voices, the part-of-speech taggers and the music stems. It is an R2 bucket behind a public origin.

## The manifest

`crates/aula-site/hosted.tsv` has one row for each object of the bucket, sorted by key. It is the one list of the files of the host.

| Column | What it holds |
| --- | --- |
| `key` | The key of the object in the bucket. |
| `sha256`, `bytes` | The SHA-256 and the size of the bytes. |
| `type` | The `Content-Type` of the object. |
| `license` | The license of the file (SPDX). |
| `source` | Where the same bytes come from: a URL, a file of this repository (`repo:<path>`), or a recipe of this page (`recipe:<name>`). |
| `role` | `engine`: a registry of `crates/aula-site` names the file. `notice`: nothing loads it (a license file, a notice, `voices.jsonl`). |

A file that aula loads has the key `<prefix><sha256>/<name>`, so its URL never changes and a copy kept by its URL is never old. A license file or a notice can also be beside such a file (`<prefix><sha256 of that file>/LICENSE`) or at `<prefix><name>`.

## Who reads it

| Reader | How |
| --- | --- |
| `crates/aula-site` | `build.rs` reads the manifest. `voices.rs`, `taggers.rs` and `stems.rs` name each file by its SHA-256 with `hosted("…")`. A file that is not in the manifest with the role `engine` does not compile. |
| The origin | `HOSTED_ORIGIN` of `crates/aula-site/src/hosted.rs` is the one copy. The engine gives it (`hosted-origin` of the `site` interface). The URL of a file is the origin, or the `cloud` of `aula.json`, and its key. |
| `packages/dev-scripts/phonon-voices.ts` | It writes `voices.rs` from the manifest. |
| `packages/dev-scripts/hosted.ts` | The commands below. |

## The checks

| Check | It fails on |
| --- | --- |
| The build of `aula-site` | A bad row: its columns, its SHA-256, its size, its role, two rows of one key, rows that are not sorted, a row of the role `engine` that is not at `<prefix><sha256>/<name>`. A registry file that names a SHA-256 that is not a row of the role `engine`. |
| `cargo test -p aula-site` | A row of the role `engine` that no language, voice, tagger or track names. |
| `packages/dev-scripts/test/hosted.test.ts` | The host name in a tracked file other than the constant, the engine's snapshot `catalog.json` of the player tests and the website links of `METHOD.md`. A SHA-256 or a key of the manifest in a file other than the manifest and the registry files. |
| `.github/workflows/hosted.yml` (by hand: `gh workflow run hosted.yml`) | A row that the public host does not serve with its size, its SHA-256 and its type, or a row of the role `engine` without `Cache-Control: public, max-age=31536000, immutable`. It uses no key. |
| `node packages/dev-scripts/hosted.ts check` | An object of the bucket with no row, a row with no object, or another size. It lists the bucket read-only with the local rclone remote `r2-assets`. |

## Add or change a file

1. Make the file from its source (the sections below), and put it in the asset cache at `<sha256>/<name>`. For a row whose source is a URL or a file of this repository, `node packages/dev-scripts/hosted.ts fetch` does it.
2. Add its row to the manifest. A new version of a file is a new row: a key never gets other bytes.
3. Name it in its registry file with `hosted("<sha256>")`. For a voice, run `node packages/dev-scripts/phonon-voices.ts`.
4. Run `node packages/dev-scripts/hosted.ts upload`. It is the only way to write to the bucket. It uploads each row that the bucket does not have, with its type and an immutable `Cache-Control`, and never changes an object. It needs the rclone remote `r2-assets` with a key of the bucket. No key is in CI, in the repository or in a doc.
5. Run `gh workflow run hosted.yml`.

## The sources

### Phonon (`aula-models/phonon/`)

The weights, the tokenizer and the config of Phonon 31M (English, Apache-2.0) and of Phonon 40M (Portuguese and Spanish, CC BY-NC 4.0), the file of each voice, and `voices.jsonl`, the catalogue of the voices. Each row has a Hugging Face URL that is pinned by commit. The license files and the notices beside them are the Apache-2.0 license of Phonon 31M, `packages/dev-scripts/phonon/LICENSE-CC-BY-NC-4.0`, `packages/dev-scripts/phonon/NOTICE` and `packages/dev-scripts/phonon/NOTICE-CC-BY-NC-4.0`.

### The taggers (`aula-models/spacy/<model>-3.8.0/`)

`recipe:tagger`. The weights and the labels of spaCy's `pt_core_news_sm` 3.8.0 (CC BY-SA 4.0) and `es_core_news_sm` 3.8.0 (GPL-3.0). In `crates/aula-voice-g2p`:

```bash
uv run --frozen --project tools python -I tools/export_tagger.py pt_core_news_sm data
uv run --frozen --project tools python -I tools/export_tagger.py es_core_news_sm data
```

`tools/uv.lock` pins the models. `LICENSE` and `LICENSES_SOURCES` are the files of the same name in the folder of the model package that uv installs (`<model>/<model>-3.8.0/`). The `NOTICE` of each model is `crates/aula-voice-g2p/NOTICE-<model>`.

### aula-voice (`aula-voice/models/<release>/`)

The weight file `aula-voice.avw` (AVW2, 17,204,864 bytes) of each language, with its `LICENSE` and `NOTICE` (Apache-2.0). Each is an asset of a release of [aula-voice](https://github.com/lucasavila00/aula-voice) with the same bytes:

| Language | Release | Made from |
| --- | --- | --- |
| en | `models-avw2-1c1077cb` | `v0.2.13` |
| pt-BR | `models-avw2-b9ce01b0` | `v0.0.1-pt-br` |
| es | `models-avw2-5b7fc1a5` | `v0.0.2-es-419` |

To make it again: give `model.safetensors` and `config.json` of the source release to `weight-file` of the engine (the float32 AVW2 file), then in aula-voice run `uv run --frozen python -m aula_voice.avw2 IN OUT` (`src/aula_voice/avw2.py`). The `models-avw-*` releases hold the older AVW1 files, which are not the input of `avw2.py`.

### The music stems (`aula-ost/stems/`)

The 48 stems of the 3 tracks, with `LICENSE` and `NOTICE` (Apache-2.0). Each is an asset of the release [`v0.2.0` of aula-ost](https://github.com/lucasavila00/aula-ost/releases/tag/v0.2.0), with the same bytes. `python -m aula_ost.build` at the commit of that release made them. The generator does not give the same bytes each time, so the release is the record.
