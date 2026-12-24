//! aula's host of files ([ADR 38](../../docs/adr/38-asset-host.md)): its origin, and the files of
//! its manifest `hosted.tsv`. A file has one URL shape on its origin: `<origin>/aula-cdn/<key>`. The
//! key is `<prefix><name>-<hash>.<ext>`, where the hash is the first 8 hex digits of the SHA-256 of
//! the file. A registry of `aula-site` (the voices, the G2P models, the stems) names a file by its
//! SHA-256 with `hosted`: a file that is not in the manifest with such a key and the role `engine`
//! does not compile. `hosted_sha256` gives the full SHA-256 of a key, to check a download.
//! `cache_control` gives the `Cache-Control` of each server of aula, and of each upload.
//!
//! The binary of the crate is the tool of the host: `cargo run -p aula-cdn -- <command>`.
//!
//! | Command  | What it does |
//! | -------- | ------------ |
//! | `fetch`  | Gets each row whose source is a URL or a file of this repository into the asset cache (`<sha256>/<name>`), and checks its size and SHA-256. |
//! | `public` | Gets each row from the public host at its key, and checks its status, its size, its SHA-256, its `Content-Type`, and the `Cache-Control` of a row whose key has a hash of the file. It uses no key. `hosted.yml` runs it. |
//! | `check`  | Lists the bucket read-only with the rclone remote `r2-assets:aula-assets`, and fails on an object with no row, a row with no object, or another size. |
//! | `upload` | Uploads each row that the bucket does not have, from the asset cache, after a check of its size and SHA-256, with its `type` and an immutable `Cache-Control`. rclone's `--immutable` refuses to change an object. Then it checks the bucket again. |
//!
//! No command prints a key or a token, and none deletes or overwrites an object. The tool runs
//! `curl` and `rclone` as child processes.

/// The origin of aula's host. The URL of a hosted file is `<origin>/aula-cdn/<key>`. An aula-cloud
/// install serves the same file at the same path of its own origin.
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

/// The `Cache-Control` of a file whose name has a hash of its content, for anyone.
pub const IMMUTABLE: &str = "public, max-age=31536000, immutable";

/// The `Cache-Control` of the answer at `path` of a server of aula (ADR 44): the one place of the
/// two rules. A file whose name has a hash of its content never changes, so each cache keeps it:
/// `private` when a person must sign in to get it (`signed_in`). The browser asks the server each
/// time for a path with a fixed name. The speech of a sentence, whose name is a full SHA-256, never
/// changes too.
pub fn cache_control(path: &str, signed_in: bool) -> &'static str {
    let name = path.rsplit('/').next().unwrap_or(path);
    let stem = name.rsplit_once('.').map_or(name, |(stem, _)| stem);
    let hash = |text: &str, digits: usize| {
        text.len() == digits && text.bytes().all(|digit| matches!(digit, b'0'..=b'9' | b'a'..=b'f'))
    };
    let kept = hash(name, 64) || stem.rsplit_once('-').is_some_and(|(_, last)| hash(last, 8));
    match (kept, signed_in) {
        (true, false) => IMMUTABLE,
        (true, true) => "private, max-age=31536000, immutable",
        (false, _) => "no-cache",
    }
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_name_with_a_hash_is_immutable() {
        for path in [
            "aula-npm/assets/index-0a1b2c3d.js",
            "v/code/index.js-0a1b2c3d.map",
            "LICENSE-0a1b2c3d",
            &format!("aula-speech/{}", "0a".repeat(32)),
        ] {
            assert_eq!(cache_control(path, false), IMMUTABLE, "{path}");
            assert_eq!(cache_control(path, true), "private, max-age=31536000, immutable", "{path}");
        }
        for path in [
            "",
            "index.html",
            "video-0a1b2c3d/index.html",
            "llms.txt",
            "aula-npm/assets/0a1b2c3d/index.js",
            "aula-npm/assets/index-DVExDwpz.js",
            "0a1b2c3d.js",
        ] {
            assert_eq!(cache_control(path, false), "no-cache", "{path}");
            assert_eq!(cache_control(path, true), "no-cache", "{path}");
        }
    }
}
