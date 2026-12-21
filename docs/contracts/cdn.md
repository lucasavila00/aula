# Contract: aula's CDN

aula's CDN serves the large files that a player loads and that are not in npm: the voice models, the taggers and the music stems. A released player loads them for as long as it is used, so the CDN only grows.

## Terms

| Term | Meaning | Example |
| --- | --- | --- |
| `<key>` | The path of a file on the CDN. It is unique, and it never changes. | `aula-ost/stems/4c1e…/major-125-pad-0.wav` |
| `<prefix>` | The first part of a key. It names the group of the file. | `aula-ost/stems/` |
| `<sha256>` | The SHA-256 of the bytes of the file: 64 lowercase hexadecimal characters. | `4c1e…` |
| `<name>` | The file name. | `major-125-pad-0.wav` |
| `<cloud>` | The origin of an aula-cloud install. | `https://videos.example.com` |
| `<site>` | The URL of the root of a site of `aula site`. It ends with `/`. | `https://example.com/course/` |

## File keys

The site metadata gives the key as `<prefix><sha256>/<name>`. The active file in the [manifest](../../crates/aula-cdn/hosted.tsv) has the path `aula-cdn/<key>`. Add `aula-cdn/` once when you make the URL. Existing objects at older paths remain available to the releases that use them.

| Prefix | What its files are |
| --- | --- |
| `aula-models/phonon/` | The Phonon voice models and voices. |
| `aula-models/spacy/<model>/` | The spaCy taggers of pt-BR and es. |
| `aula-ost/stems/` | The music stems. |
| `aula-voice/models/<voice>/` | The weights of the aula voices. |

## The URL of a file

| Where the file is | URL |
| --- | --- |
| aula's CDN | `<origin>/aula-cdn/<key>`, where `<origin>` is `HOSTED_ORIGIN` in `crates/aula-cdn/src/lib.rs` |
| An aula-cloud install | `<cloud>/aula-cdn/<key>` |
| A site made with `aula site --copy-cdn` | `<site>aula-cdn/<key>` |

## File responses

A successful GET returns status `200` and the file bytes. The byte count and SHA-256 must match the manifest. Each published URL continues to serve the same bytes. A new file needs a new key.

| Server | Response headers |
| --- | --- |
| Origin | The manifest specifies the file's `Content-Type`. Engine files use `Cache-Control: public, max-age=31536000, immutable`. |
| Cloud mirror | The mirror permits cross-origin reads and serves immutable files. Clients cannot depend on the mirror sending the manifest's MIME type. See [public URLs](public-urls.md). |
| Site with copied files | The site supplies the bytes. Its web server sets the headers. |

[ADR 38](../adr/38-asset-host.md) describes the manifest, checks and upload procedure.
