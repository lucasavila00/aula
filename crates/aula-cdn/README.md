# aula-cdn

<!-- cargo-rdme start -->

aula's host of files ([ADR 38](../../docs/adr/38-asset-host.md)): its origin, and the files of
its manifest `hosted.tsv`. A file has one URL shape on its origin: `<origin>/aula-cdn/<key>`. The
key is `<prefix><name>-<hash>.<ext>`, where the hash is the first 8 hex digits of the SHA-256 of
the file. A registry of `aula-site` (the voices, the English G2P, the stems) names a file by its
SHA-256 with `hosted`: a file that is not in the manifest with such a key and the role `engine`
does not compile. `hosted_sha256` gives the full SHA-256 of a key, to check a download.
`cache_control` gives the `Cache-Control` of each server of aula, and of each upload.

The binary of the crate is the tool of the host: `cargo run -p aula-cdn -- <command>`.

| Command  | What it does |
| -------- | ------------ |
| `fetch`  | Gets each row whose source is a URL or a file of this repository into the asset cache (`<sha256>/<name>`), and checks its size and SHA-256. |
| `public` | Gets each row from the public host at its key, and checks its status, its size, its SHA-256, its `Content-Type`, and the `Cache-Control` of a row whose key has a hash of the file. It uses no key. `hosted.yml` runs it. |
| `check`  | Lists the bucket read-only with the rclone remote `r2-assets:aula-assets`, and fails on an object with no row, a row with no object, or another size. |
| `upload` | Uploads each row that the bucket does not have, from the asset cache, after a check of its size and SHA-256, with its `type` and an immutable `Cache-Control`. rclone's `--immutable` refuses to change an object. Then it checks the bucket again. |

No command prints a key or a token, and none deletes or overwrites an object. The tool runs
`curl` and `rclone` as child processes.

<!-- cargo-rdme end -->
