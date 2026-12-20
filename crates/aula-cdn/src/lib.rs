//! aula's host of files ([ADR 38](../../docs/adr/38-asset-host.md)): its origin, and the files of
//! its manifest `hosted.tsv` that are at `aula-cdn/<prefix><sha256>/<name>`. A file has one URL
//! shape on its origin: `<origin>/aula-cdn/<key>`. A registry of `aula-site` (the voices, the
//! taggers, the stems) names a file by its SHA-256 with `hosted`: a file that is not in the
//! manifest with the role `engine` does not compile. The older rows of the manifest stay for the
//! old objects and their checks; `hosted` reads only the rows whose key starts with `aula-cdn/`.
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

/// A pinned file of a registry: its key on aula's host is `<prefix><sha256>/<name>`, which is the
/// row key of the manifest without `aula-cdn/`.
#[derive(Clone, Copy, Debug)]
pub struct Pin {
    /// The prefix of its key (`aula-ost/stems/`).
    pub prefix: &'static str,
    /// Its name on the host.
    pub name: &'static str,
    /// Its size in bytes.
    pub bytes: u32,
    /// Its SHA-256, in hex.
    pub sha256: &'static str,
}

/// A file of the manifest at `aula-cdn/<prefix><sha256>/<name>`, with its key `<prefix><sha256>/<name>`,
/// and whether its role is `engine` (a registry names it) or `notice` (nothing loads it).
pub struct Row {
    /// The file.
    pub pin: Pin,
    /// True for the role `engine`.
    pub engine: bool,
}

include!(concat!(env!("OUT_DIR"), "/hosted.rs"));

/// The file of the manifest whose SHA-256 is `sha256` and whose role is `engine`. It panics when
/// the manifest has no such file: in a constant, that is a compile error.
pub const fn hosted(sha256: &str) -> Pin {
    let mut index = 0;
    while index < HOSTED.len() {
        if HOSTED[index].engine && same(HOSTED[index].pin.sha256, sha256) {
            return HOSTED[index].pin;
        }
        index += 1;
    }
    panic!("hosted.tsv has no file of this SHA-256");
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
