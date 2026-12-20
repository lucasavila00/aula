# ADR 38: aula's asset host is append-only, with one manifest

## Decision

aula downloads its large files (voice weights, models, music stems) from one asset host. For aula, the host is only a CDN at one URL: aula knows nothing of how it stores the files. aula needs one thing from it: each file is written one time and never changed or deleted.

This host is not the storage of an aula-cloud install, which has its own rule ([ADR 33](33-cloud-r2-is-immutable.md)).

- **One URL shape.** A CDN file is at `<origin>/aula-cdn/<key>`. The origin is aula's host, or the `cloud` of `aula.json` for an aula-cloud install. The `key` is `<prefix><sha256>/<name>`. A site copies a file to `aula-cdn/<key>` and `aula web` serves it there.
- **A key names its content.** A new version of a file (new weights, new stems) is a new file with a new key.
- **A write never replaces.** An upload fails when the key exists.
- **Nothing deletes.** No script, workflow or person deletes a file of the host. A file that no aula names any more stays.
- **Served as immutable.** Each file is served with `Cache-Control: public, max-age=31536000, immutable`.

- **One manifest.** `crates/aula-cdn/hosted.tsv` lists every file of the host, with its source and the way to make it again. The sections below say how it is read, checked and changed.

## Why

A released aula, a site and a video pin the files they use by SHA-256. A file that never changes and never goes away keeps every one of them working, and can be cached anywhere with no check.

No delete means no decision about which old aula is still in use, and no broken video after a wrong one.

## Consequences

- The host grows with each new file. Storage is cheap next to a broken release.
- A mistake in an uploaded file is fixed with a new file and a new key, never by a replacement.
- A copy of a CDN file in a site keeps the key. `aula site --copy-cdn` writes the copy at `aula-cdn/<key>`. `aula web` serves the same path.
- The old files of aula's host stay in the bucket at `<key>`, and their rows stay in the manifest. No registry or player reads them.

## The manifest and the files


### The manifest

`crates/aula-cdn/hosted.tsv` has one row for each object of the bucket, sorted by key. It is the one list of the files of the host.

| Column | What it holds |
| --- | --- |
| `key` | The key of the object in the bucket. |
| `sha256`, `bytes` | The SHA-256 and the size of the bytes. |
| `type` | The `Content-Type` of the object. |
| `license` | The license of the file (SPDX). |
| `source` | Where the same bytes come from: a URL, a file of this repository (`repo:<path>`), or a recipe of this page (`recipe:<name>`). |
| `role` | `engine`: a registry of `crates/aula-site` names the file. `notice`: nothing loads it (a license file, a notice, `voices.jsonl`). |

A file that aula loads has a row at `aula-cdn/<key>`, where `<key>` is `<prefix><sha256>/<name>`. Its URL is the origin and that row key, so it never changes and a copy kept by its URL is never old. The old rows at `<key>` stay in the manifest for the old objects: they are checked, and nothing reads them for a URL or a registry. The manifest is append-only: a row is added, and no row is changed or removed. A license file or a notice can also be beside such a file (`<prefix><sha256 of that file>/LICENSE`) or at `<prefix><name>`.

### Who reads it

| Reader | How |
| --- | --- |
| `crates/aula-cdn` | `build.rs` checks every row and gives the table that `hosted("…")` reads from the rows in `aula-cdn/`. |
| `crates/aula-site` | `voices.rs`, `taggers.rs` and `stems.rs` name each file by its SHA-256 with `hosted("…")`. A file that is not in the manifest with the role `engine` does not compile. |
| The origin | `HOSTED_ORIGIN` of `crates/aula-cdn` is the one copy. The engine gives it (`hosted-origin` of the `site` interface). The URL of a file is `<origin>/aula-cdn/<key>`, where the origin is aula's host or the `cloud` of `aula.json`. |
| `packages/dev-scripts/phonon-voices.ts` | It writes `voices.rs` from the manifest. |
| `cargo run -p aula-cdn -- <command>` | The commands below. |

### The checks

| Check | It fails on |
| --- | --- |
| The build of `aula-cdn` | A bad row: its columns, its SHA-256, its size, its role, two rows of one key, rows that are not sorted, a row of the role `engine` whose key (without `aula-cdn/`) is not at `<prefix><sha256>/<name>`, or two rows of the same set (`aula-cdn/` or the old rows) at one SHA-256. |
| The build of `aula-site` | A registry file that names a SHA-256 that is not a row of the role `engine`. |
| `cargo test -p aula-site` | A row of the role `engine` that no language, voice, tagger or track names. |
| `cargo test -p aula-cdn` | The host name in a tracked file other than the constant, the engine's snapshot `catalog.json` of the player tests and the website links of `METHOD.md`. A SHA-256 or a key of the manifest in a file other than the manifest and the registry files. |
| `.github/workflows/hosted.yml` (by hand: `gh workflow run hosted.yml`) | A row that the public host does not serve with its size, its SHA-256 and its type, or a row of the role `engine` without `Cache-Control: public, max-age=31536000, immutable`. It uses no key. |
| `cargo run -p aula-cdn -- check` | An object of the bucket with no row, a row with no object, or another size. It checks the old rows and the rows in `aula-cdn/`. It lists the bucket read-only with the local rclone remote `r2-assets`. |

### Add or change a file

1. Make the file from its source (the sections below), and put it in the asset cache at `<sha256>/<name>`. For a row whose source is a URL or a file of this repository, `cargo run -p aula-cdn -- fetch` does it.
2. Add its row to the manifest at `aula-cdn/<key>`. A new version of a file is a new row: a key never gets other bytes. Do not change or remove an old row.
3. Name it in its registry file with `hosted("<sha256>")`. For a voice, run `node packages/dev-scripts/phonon-voices.ts`.
4. Run `cargo run -p aula-cdn -- upload`. It is the only way to write to the bucket. It uploads each row that the bucket does not have, with its type and an immutable `Cache-Control`, and never changes or deletes an object. It needs the rclone remote `r2-assets` with a key of the bucket. No key is in CI, in the repository or in a doc.
5. Run `gh workflow run hosted.yml`.

### The sources

#### Phonon (`aula-models/phonon/`)

The weights, the tokenizer and the config of Phonon 31M (English, Apache-2.0) and of Phonon 40M (Portuguese and Spanish, CC BY-NC 4.0), the file of each voice, and `voices.jsonl`, the catalogue of the voices. Each row has a Hugging Face URL that is pinned by commit. The license files and the notices beside them are the Apache-2.0 license of Phonon 31M, `packages/dev-scripts/phonon/LICENSE-CC-BY-NC-4.0`, `packages/dev-scripts/phonon/NOTICE` and `packages/dev-scripts/phonon/NOTICE-CC-BY-NC-4.0`.

#### The taggers (`aula-models/spacy/<model>-3.8.0/`)

`recipe:tagger`. The weights and the labels of spaCy's `pt_core_news_sm` 3.8.0 (CC BY-SA 4.0) and `es_core_news_sm` 3.8.0 (GPL-3.0). In `crates/aula-voice-g2p`:

```bash
uv run --frozen --project tools python -I tools/export_tagger.py pt_core_news_sm data
uv run --frozen --project tools python -I tools/export_tagger.py es_core_news_sm data
```

`tools/uv.lock` pins the models. `LICENSE` and `LICENSES_SOURCES` are the files of the same name in the folder of the model package that uv installs (`<model>/<model>-3.8.0/`). The `NOTICE` of each model is `crates/aula-voice-g2p/NOTICE-<model>`.

#### aula-voice (`aula-voice/models/<release>/`)

The weight file `aula-voice.avw` (AVW2, 17,204,864 bytes) of each aula voice, with its `LICENSE` and `NOTICE` (Apache-2.0). Each is an asset of a release of [aula-voice](https://github.com/lucasavila00/aula-voice) with the same bytes:

| Voice | Language | Release | Made from |
| --- | --- | --- | --- |
| `aula/emma` | en | `models-avw2-1c1077cb` | `v0.2.13` |
| `aula/dora-pt` | pt-BR | `models-avw2-b9ce01b0` | `v0.0.1-pt-br` |
| `aula/dora-es` | es | `models-avw2-5b7fc1a5` | `v0.0.2-es-419` |

To make it again: give `model.safetensors` and `config.json` of the source release to `weight-file` of the engine (the float32 AVW2 file), then in aula-voice run `uv run --frozen python -m aula_voice.avw2 IN OUT` (`src/aula_voice/avw2.py`). The `models-avw-*` releases hold the older AVW1 files, which are not the input of `avw2.py`.

#### The music stems (`aula-ost/stems/`)

The 48 stems of the 3 tracks, with `LICENSE` and `NOTICE` (Apache-2.0). Each is an asset of the release [`v0.2.0` of aula-ost](https://github.com/lucasavila00/aula-ost/releases/tag/v0.2.0), with the same bytes. `python -m aula_ost.build` at the commit of that release made them. The generator does not give the same bytes each time, so the release is the record.
