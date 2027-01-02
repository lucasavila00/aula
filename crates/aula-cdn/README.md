# aula-cdn

<!-- cargo-rdme start -->

## What it is

The list of the files on aula's host, as the lock file of a package manager: the address, the size and the hash of each one.
aula does not ship its large files in npm: the voices, the models that read a text, and the music. The list is `hosted.tsv`.
For each file it has its key (its path on the host), its size, its SHA-256, its license and its source.

It knows the words of a list of files: host, key, hash, cache, license.

## What it refuses

- **What a file is for.** The name of a voice or of an instrument looks right here, because each one has a file, but
  `aula-voices` and `aula-sound` have it.
- **A connection, in its library.** A page also gets the library, and it cannot have the network code of the programs. A program
  gives the bytes of its answer to `Download`.

## What it exports

| Concept | Why it is here |
| --- | --- |
| `hosted` and `Pin`: a file of the list, by its SHA-256 | A crate names its file in a constant. A file that is not in the list is then a compile error, and not a failed download on the computer of a person |
| `hosted_file` and `HostedFile`: the URL of a file, its place in the asset cache, and its path in a site | The same file can come from aula's host, from an aula-cloud install or from the site itself. All programs must make the same URL and the same path |
| `hosted_key`: a file of the list, by its key | A mirror of the host gets the key from a request. It must send no request for a key that is not in the list, and it needs the full SHA-256 to check the download |
| `Download`: the place of a file in the asset cache, while a program downloads it. Not in WebAssembly | Two programs, or two builds, can need the same file at the same moment. One downloads it, with the check of its hash, and the others wait (`cached-dag`) |
| `HOSTED_ORIGIN` | The one place with the address of the host |
| `asset_cache` and `CDN_FOLDER` | Where the asset cache of a person is, and the folder of these files in it. Each program and each test must find the same files |
| `has_hash` and `IMMUTABLE` | A file with a hash in its name never changes, so a browser can keep it. The host and a mirror must decide this in the same way |

Only for tests, with the feature `test-support`: `ENGINE_FILES`, the SHA-256 and the source of each file that aula must name.

The program of the crate has the commands below. A person runs them, and `hosted.yml` runs `public`.

## What it does not do

| Work | Who does it |
| --- | --- |
| Which file a voice or a text model has | `aula-voices` |
| Which file an instrument has | `aula-sound` |
| Send the request for a file when aula needs it | `aula-runtime`, and the build server of aula-cloud |

## The program

| Command  | What it does |
| -------- | ------------ |
| `fetch`  | Gets each row into the asset cache (`cdn/<sha256>/<name>`), and checks its size and SHA-256. It uses `Download`, so a file at its place is complete. |
| `public` | Gets each row from the public host at its key, and checks its status, its size, its SHA-256, its `Content-Type`, and the `Cache-Control` of a row whose key has a hash of the file. It uses no key. `hosted.yml` runs it. |
| `check`  | Lists the bucket read-only with the rclone remote `r2-assets:aula-assets`, and fails on an object with no row, a row with no object, or another size. |
| `upload` | Uploads each row that the bucket does not have, from the asset cache, after a check of its size and SHA-256, with its `type` and an immutable `Cache-Control`. A key with no hash of the file gets `no-cache`. The old files `<sha256>/LICENSE` get it too. rclone's `--immutable` refuses to change an object. Then it checks the bucket again. |

No command prints a key or a token, and none deletes or overwrites an object. The tool runs
`curl` and `rclone` as child processes.

## Add or change a file

1. Get the bytes from the source below, and record the SHA-256 and the size.
2. Add its row to `hosted.tsv` at `aula-cdn/<key>`. A new version of a file is a new row. [The contract](../../docs/contracts/cdn.md) has the columns.
3. Run `cargo run -p aula-cdn -- fetch` when the source is a URL. For another source, put the file in the asset cache at `cdn/<sha256>/<name>-<hash>.<ext>`.
4. Name it in its registry file with `hosted("<sha256>")`.
5. Run `cargo run -p aula-cdn -- upload`. It needs the rclone remote `r2-assets` with a key of the bucket.
6. Run `gh workflow run hosted.yml`.

A row is never removed. Only its `role` changes, to `notice`, when no registry names the file any more. The source of a file of this repository is its URL at a commit.

## The licenses

Each license text and each notice is one time below the prefix of the files that it is for, with its own hash. The exception is the license text of the G2P models. The `license` column of a file gives its texts:

| Files | `license` | License text | Notice |
| --- | --- | --- | --- |
| `aula-models/g2p/` | `CC-BY-SA-4.0` | `LICENSE-<hash>` of `aula-models/spacy/pt_core_news_sm-3.8.0/` | `NOTICE-<hash>` |
| `aula-models/phonon/` | `Apache-2.0` | `LICENSE-<hash>` | `NOTICE-<hash>` |
| `aula-models/phonon/` | `CC-BY-NC-4.0` | `LICENSE-CC-BY-NC-4.0-<hash>` | `NOTICE-CC-BY-NC-4.0-<hash>` |
| `aula-models/spacy/<model>-3.8.0/` | The license of the model | `LICENSE-<hash>`, and `LICENSES_SOURCES-<hash>` for its training data | `NOTICE-<hash>` |
| `aula-ost/stems/` | `Apache-2.0` | `LICENSE-<hash>` | `NOTICE-<hash>` |
| `aula-voice/models/<family>/` | `Apache-2.0` | `LICENSE-<hash>` | `NOTICE-<hash>` |

## The sources

- **Phonon** (`aula-models/phonon/`): the weights, the tokenizer and the config of Phonon 31M (English, Apache-2.0) and of Phonon 40M (Portuguese and Spanish, CC BY-NC 4.0), the file of each voice, and `voices.jsonl`, the catalogue of the voices. No registry names them. Each row has a URL that is pinned by commit.
- **The G2P models** (`aula-models/g2p/`): `g2p_<language>-<hash>.safetensors` of `en`, `pt` and `es`. Each is an asset of its G2P release of [aula-voice](https://github.com/lucasavila00/aula-voice), with the same bytes. Its `NOTICE` is `crates/aula-voice-g2p/NOTICE-g2p_<language>`.
- **The taggers** (`aula-models/spacy/<model>-3.8.0/`): the weights and the labels of the taggers of spaCy's `pt_core_news_sm` 3.8.0 (CC BY-SA 4.0) and `es_core_news_sm` 3.8.0 (GPL-3.0). No registry names them. The license text of CC BY-SA 4.0 is also that of the G2P models. Each row has a URL of this repository that is pinned by commit.
- **aula-voice** (`aula-voice/models/<family>/`): the weight file `aula-voice-<hash>.avw` of each aula voice. Each is an asset of the model release of aula-voice, with the same bytes. To make it again, give `model.safetensors` and `config.json` of the release to `weight_file` of `crates/aula-voice-tts`. Then run `uv run --frozen python -m aula_voice.avw2 IN OUT` in aula-voice.
- **The music stems** (`aula-ost/stems/`): the 48 stems of the 3 tracks. Each is an asset of the release [`v0.2.0` of aula-ost](https://github.com/lucasavila00/aula-ost/releases/tag/v0.2.0), with the same bytes. The name of a stem on the host starts with its track; the release has the stems of `major-107` with no track in the name (`pad-0.wav`). `python -m aula_ost.build` at the commit of that release made them. The generator does not give the same bytes each time, so the release is the record.

<!-- cargo-rdme end -->
