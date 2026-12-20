# Contract: aula's CDN

| | |
| --- | --- |
| Origin | `https://aula.lucasavila.com` (`HOSTED_ORIGIN`, `crates/aula-cdn/src/lib.rs`) |
| Manifest | `crates/aula-cdn/hosted.tsv` |
| Tool | `cargo run -p aula-cdn -- fetch \| public \| check \| upload` |
| Decision | ADR 38 |

## Manifest row

`hosted.tsv`: tab-separated, one header line, one row for each file.

```ts
interface HostedRow {
  key: string; // `<prefix><sha256>/<name>`, or `<prefix><name>` for a notice
  sha256: string; // 64 lowercase hex, of the bytes
  bytes: number;
  type: "application/octet-stream" | "application/json" | "audio/wav" | "text/plain; charset=utf-8";
  license: string; // SPDX id
  source: string; // URL, or `repo:<path>`
  role: "engine" | "notice"; // engine: a registry of aula-site names it; notice: nothing loads it
}
```

| Prefix | Files |
| --- | --- |
| `aula-models/phonon/` | Phonon voice models and voices |
| `aula-models/spacy/<model>/` | spaCy taggers |
| `aula-ost/stems/` | Music stems |
| `aula-voice/models/<voice>/` | aula voice weights |

## URL

| Host | URL of a file |
| --- | --- |
| aula's CDN | `https://aula.lucasavila.com/<key>` |
| aula-cloud install | `<cloud>/aula-cdn/<key>` |
| Site with `--copy-cdn` | `<site>aula-cdn/<key>` |

## Response

| Header | Value |
| --- | --- |
| `Content-Type` | `type` of the row |
| `Cache-Control` (role `engine`) | `public, max-age=31536000, immutable` |
| Body | `bytes` bytes, SHA-256 `sha256` |

## Rules

| Rule | |
| --- | --- |
| Append-only | A row is never changed or removed. An object is never overwritten or deleted. |
| Compile check | A registry that names a SHA-256 with no `engine` row does not compile (`hosted()`). |
| Public check | `public` fetches every row and checks status, size, SHA-256, `Content-Type`, `Cache-Control` (`hosted.yml`). |
| Bucket check | `check` fails on an object with no row, a row with no object, or another size. |
| Upload | Only rows the bucket does not have; `rclone --immutable`. |
