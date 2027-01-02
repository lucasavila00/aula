# Contract: aula's CDN

aula's CDN serves the large files that a player or a page with `@beff/aula-voice` loads and that are not in npm: the voice models, the G2P models and the music stems. A released version loads them for as long as it is used, so the CDN only grows.

## Terms

| Term | Meaning | Example |
| --- | --- | --- |
| `<key>` | The path of a file on the CDN. It is unique, and it never changes. | `aula-ost/stems/major-125-pad-0-4c1e09ab.wav` |
| `<prefix>` | The first part of a key. It names the group of the file. | `aula-ost/stems/` |
| `<name>` | The name of the file, with no extension. | `major-125-pad-0` |
| `<hash>` | The first 8 characters of the SHA-256 of the bytes of the file, in lowercase hexadecimal. | `4c1e09ab` |
| `<ext>` | The extension of the file. | `wav` |
| `<cloud>` | The origin of an aula-cloud install, given by the `cloud` field of `aula.json`. In a build on a server, it is the origin of [that server](build-play.md#the-sandbox). | `https://videos.example.com` |
| `<site>` | The URL of the root of a site of `aula build`. It ends with `/`. | `https://example.com/course/` |

## File keys

A key is `<prefix><name>-<hash>.<ext>`. The key of a file with no extension is `<prefix><name>-<hash>`: for example, `<prefix>LICENSE-<hash>`.

Each row with the role `engine` has such a key. A row with the role `notice` can have an older shape. aula loads no file of these shapes:

| Older shape | Example |
| --- | --- |
| `<prefix><full SHA-256>/<name>.<ext>` | `aula-ost/stems/9b1f…/major-125-pad-0.wav` |
| `<prefix><name>` | `<prefix>LICENSE` |

[The manifest](#the-manifest) gives the key and the full SHA-256 of each file. Use the full SHA-256 to check the bytes after a download: the `<hash>` in the name is too short for that check.

In the [manifest](../../crates/aula-cdn/hosted.tsv), the row of the file has the path `aula-cdn/<key>`. Some rows with the role `notice` have no `aula-cdn/`. Add `aula-cdn/` once when you make the URL.

## The manifest

`crates/aula-cdn/hosted.tsv` lists each file of the CDN. It is a tab-separated file with one header line and one line for each file.

```ts
/** One line of hosted.tsv. */
interface HostedRow {
  /** The path of the file on the CDN: `aula-cdn/<key>`. A row with the role "notice" can have [an older shape](#file-keys). */
  key: string;
  /** The SHA-256 of the bytes: 64 lowercase hexadecimal characters. */
  sha256: string;
  /** The size in bytes. */
  bytes: number;
  /** The Content-Type that the CDN sends. */
  type: "application/octet-stream" | "application/json" | "audio/wav" | "text/plain; charset=utf-8";
  /** The SPDX id of the license of the file. */
  license: string;
  /** The URL that the file comes from. */
  source: string;
  /** "engine": a registry of aula names the file. "notice": no registry names it, for example a license text or a file that only older releases load. */
  role: "engine" | "notice";
}
```

| Prefix | What its files are |
| --- | --- |
| `aula-models/g2p/` | The G2P model of each language. A page with `@beff/aula-voice` loads it, and a player does not. |
| `aula-models/phonon/` | The models and the voices of Phonon. aula does not load them. |
| `aula-models/spacy/<model>/` | spaCy taggers of pt-BR and es. aula does not load them. The license text of the pt-BR tagger is also the license text of the G2P models. |
| `aula-ost/stems/` | The music stems. |
| `aula-voice/models/<voice>/` | The weights of the aula voices. |

Below a prefix are also the license texts and the notices of its files. A new text is a new file, and the old one stays. The `license` of a file gives its text: see [the licenses](../../crates/aula-cdn/README.md#the-licenses).

## The URL of a file

| Where the file is | URL |
| --- | --- |
| aula's CDN | `<origin>/aula-cdn/<key>`, where `<origin>` is `HOSTED_ORIGIN` in `crates/aula-cdn/src/lib.rs` |
| An aula-cloud install | `<cloud>/aula-cdn/<key>` |
| A site made with `aula build --copy-cdn` | `<site>aula-cdn/<key>` |

## The answer

The origin returns the following response for a file.

| Part | Value |
| --- | --- |
| Status | `200` |
| `Content-Type` | The `type` of the row. |
| `Cache-Control` | `public, max-age=31536000, immutable`. |
| Body | The bytes of the file. Its size is `bytes`, and its SHA-256 is `sha256`. |

| Server | Response headers |
| --- | --- |
| Origin | The manifest specifies the file's `Content-Type`. Each file at `aula-cdn/<key>` has `Cache-Control: public, max-age=31536000, immutable`, also when its key has no hash: a file never changes. |
| Cloud mirror | The mirror permits cross-origin reads. Each file has the same `Cache-Control` as on the origin. Clients cannot depend on the mirror sending the manifest's MIME type. See [public URLs](public-urls.md). |
| Site with copied files | The site supplies the bytes. Its web server sets the headers. |

[The README of `aula-cdn`](../../crates/aula-cdn/README.md) has the checks and the upload.

## The rules

| Rule | What it means |
| --- | --- |
| Append-only | A row is never removed. Only its `role` can change. A file on the CDN is never changed or deleted. A new file gets a new row. |
| Checked at compile time | aula names each file that it loads by its SHA-256. If `hosted.tsv` has no `engine` row with that SHA-256 and its `<hash>` in the name, aula does not compile. |
| Checked in public | The command `cargo run -p aula-cdn -- public` gets each row from the CDN. It checks the status, the size, the SHA-256, the `Content-Type` and the `Cache-Control`. The workflow `hosted.yml` runs it. |
| Checked in the bucket | The command `check` fails when the bucket has a file with no row, a row with no file, or a file of another size. |
| Upload | The command `upload` sends only the rows that the bucket does not have. It never replaces a file. |
