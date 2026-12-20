# Contract: aula's CDN

aula's CDN serves the large files that a player loads and that are not in npm: the voice models, the taggers and the music stems. A released player loads them for as long as it is used, so the CDN only grows.

## Terms

| Term | Meaning | Example |
| --- | --- | --- |
| `<key>` | The path of a file on the CDN. It is unique, and it never changes. | `aula-ost/stems/4c1e…/major-125-pad-0.wav` |
| `<prefix>` | The first part of a key. It names the group of the file. | `aula-ost/stems/` |
| `<sha256>` | The SHA-256 of the bytes of the file: 64 lowercase hexadecimal characters. | `4c1e…` |
| `<name>` | The file name. | `major-125-pad-0.wav` |
| `<cloud>` | The origin of an aula-cloud install: the `cloud` field of `aula.json`. | `https://videos.example.com` |
| `<site>` | The URL of the root of a site of `aula site`. It ends with `/`. | `https://example.com/course/` |

## The manifest

`crates/aula-cdn/hosted.tsv` lists each file of the CDN. It is a tab-separated file with one header line and one line for each file.

```ts
/** One line of hosted.tsv. */
interface HostedRow {
  /** `<prefix><sha256>/<name>`. A notice file (role "notice") can be `<prefix><name>`. */
  key: string;
  /** The SHA-256 of the bytes. */
  sha256: string;
  /** The size in bytes. */
  bytes: number;
  /** The Content-Type that the CDN sends. */
  type: "application/octet-stream" | "application/json" | "audio/wav" | "text/plain; charset=utf-8";
  /** The SPDX id of the license of the file. */
  license: string;
  /** Where the file comes from: a URL, or `repo:<path>` for a file of the aula repository. */
  source: string;
  /** "engine": aula loads the file. "notice": a license or notice text that nothing loads. */
  role: "engine" | "notice";
}
```

| Prefix | What its files are |
| --- | --- |
| `aula-models/phonon/` | The Phonon voice models and voices. |
| `aula-models/spacy/<model>/` | The spaCy taggers of pt-BR and es. |
| `aula-ost/stems/` | The music stems. |
| `aula-voice/models/<voice>/` | The weights of the aula voices. |

## The URL of a file

| Where the file is | URL |
| --- | --- |
| aula's CDN | `<origin>/<key>`, where `<origin>` is `HOSTED_ORIGIN` in `crates/aula-cdn/src/lib.rs` |
| An aula-cloud install | `<cloud>/aula-cdn/<key>` |
| A site made with `aula site --copy-cdn` | `<site>aula-cdn/<key>` |

## The answer

| Part | Value |
| --- | --- |
| Status | `200` |
| `Content-Type` | The `type` of the row. |
| `Cache-Control` | `public, max-age=31536000, immutable`, for each row with the role `engine`. |
| Body | The bytes of the file. Its size is `bytes`, and its SHA-256 is `sha256`. |

## The rules

| Rule | What it means |
| --- | --- |
| Append-only | A row is never changed or removed. A file on the CDN is never changed or deleted. A new file gets a new row. |
| Checked at compile time | aula names each file that it loads by its SHA-256. If `hosted.tsv` has no `engine` row with that SHA-256, aula does not compile. |
| Checked in public | The command `cargo run -p aula-cdn -- public` gets each row from the CDN. It checks the status, the size, the SHA-256, the `Content-Type` and the `Cache-Control`. The workflow `hosted.yml` runs it. |
| Checked in the bucket | The command `check` fails when the bucket has a file with no row, a row with no file, or a file of another size. |
| Upload | The command `upload` sends only the rows that the bucket does not have. It never replaces a file. |
