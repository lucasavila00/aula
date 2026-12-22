//! aula's host of files ([ADR 38](../../docs/adr/38-asset-host.md)): its origin, and the files of
//! its manifest `hosted.tsv`. A file has one URL shape on its origin: `<origin>/aula-cdn/<key>`. The
//! key is `<prefix><name>-<hash>.<ext>`, where the hash is the first 8 hex digits of the SHA-256 of
//! the file. A registry of `aula-site` (the voices, the taggers, the stems) names a file by its
//! SHA-256 with `hosted`: a file that is not in the manifest with such a key and the role `engine`
//! does not compile. `hosted_sha256` gives the full SHA-256 of a key, to check a download.
//!
//! The binary of the crate is the tool of the host: `cargo run -p aula-cdn -- <command>`.
//!
//! | Command  | What it does |
//! | -------- | ------------ |
//! | `fetch`  | Gets each row whose source is a URL or a file of this repository into the asset cache (`<sha256>/<name>`), and checks its size and SHA-256. |
//! | `public` | Gets each row from the public host at its key, and checks its status, its size, its SHA-256, its `Content-Type`, and the `Cache-Control` of a row of the role `engine`. It uses no key. `hosted.yml` runs it. |
//! | `check`  | Lists the bucket read-only with the rclone remote `r2-assets:aula-assets`, and fails on an object with no row, a row with no object, or another size. |
//! | `upload` | Uploads each row that the bucket does not have, from the asset cache, after a check of its size and SHA-256, with its `type` and an immutable `Cache-Control`. rclone's `--immutable` refuses to change an object. Then it checks the bucket again. |
//!
//! No command prints a key or a token, and none deletes or overwrites an object. The tool runs
//! `curl` and `rclone` as child processes.

/// The origin of aula's host. Every URL of a hosted file is `<origin>/aula-cdn/<key>`, where the
/// origin is this one or the `cloud` of `aula.json`.
pub const HOSTED_ORIGIN: &str = "https://aula.lucasavila.com";

/// A pinned file of a registry: its key on aula's host is `<prefix><name>`, which is the row
/// key of the manifest without `aula-cdn/`.
#[derive(Clone, Copy, Debug)]
pub struct Pin {
    /// The prefix of its key (`aula-ost/stems/`).
    pub prefix: &'static str,
    /// Its name on the host, with the hash of its content (`major-125-pad-0-<hash>.wav`).
    pub name: &'static str,
    /// Its size in bytes.
    pub bytes: u32,
    /// Its SHA-256, in hex.
    pub sha256: &'static str,
}

include!(concat!(env!("OUT_DIR"), "/hosted.rs"));

/// The file of the manifest whose SHA-256 is `sha256` and whose role is `engine`. It panics when
/// the manifest has no such file: in a constant, that is a compile error.
pub const fn hosted(sha256: &str) -> Pin {
    let mut index = 0;
    while index < HOSTED.len() {
        if same(HOSTED[index].sha256, sha256) {
            return HOSTED[index];
        }
        index += 1;
    }
    panic!("hosted.tsv has no file of this SHA-256");
}

/// The SHA-256 of the file at `aula-cdn/<key>`, if the manifest has it: the key has only the first
/// digits of it.
pub fn hosted_sha256(key: &str) -> Option<&'static str> {
    KEYS.binary_search_by(|(one, _)| one.cmp(&key)).ok().map(|at| KEYS[at].1)
}

/// True when `a` and `b` are the same text.
const fn same(a: &str, b: &str) -> bool {
    let (a, b) = (a.as_bytes(), b.as_bytes());
    if a.len() != b.len() {
        return false;
    }
    let mut index = 0;
    while index < a.len() {
        if a[index] != b[index] {
            return false;
        }
        index += 1;
    }
    true
}
