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
//! | `fetch`  | Gets each row whose source is a URL or a file of this repository into the asset cache (`cdn/<sha256>/<name>`), and checks its size and SHA-256. |
//! | `public` | Gets each row from the public host at its key, and checks its status, its size, its SHA-256, its `Content-Type`, and the `Cache-Control` of a row whose key has a hash of the file. It uses no key. `hosted.yml` runs it. |
//! | `check`  | Lists the bucket read-only with the rclone remote `r2-assets:aula-assets`, and fails on an object with no row, a row with no object, or another size. |
//! | `upload` | Uploads each row that the bucket does not have, from the asset cache, after a check of its size and SHA-256, with its `type` and an immutable `Cache-Control`. rclone's `--immutable` refuses to change an object. Then it checks the bucket again. |
//!
//! No command prints a key or a token, and none deletes or overwrites an object. The tool runs
//! `curl` and `rclone` as child processes.
//!
//! # Add or change a file
//!
//! 1. Get the bytes from the source below, and record the SHA-256 and the size.
//! 2. Add its row to `hosted.tsv` at `aula-cdn/<key>`. A new version of a file is a new row. [The contract](../../docs/contracts/cdn.md) has the columns.
//! 3. Run `cargo run -p aula-cdn -- fetch` when the source is a URL or a file of this repository. For another source, put the file in the asset cache at `cdn/<sha256>/<name>-<hash>.<ext>`.
//! 4. Name it in its registry file with `hosted("<sha256>")`.
//! 5. Run `cargo run -p aula-cdn -- upload`. It needs the rclone remote `r2-assets` with a key of the bucket.
//! 6. Run `gh workflow run hosted.yml`.
//!
//! A row is never removed. Only two columns change: the `role`, to `notice`, when no registry names the file any more; and the `source`, to a URL at a commit, when this repository no longer has the file.
//!
//! # The licenses
//!
//! Each license text and each notice is one time below the prefix of the files that it is for, with its own hash. The exception is the license text of the G2P models. The `license` column of a file gives its texts:
//!
//! | Files | `license` | License text | Notice |
//! | --- | --- | --- | --- |
//! | `aula-models/g2p/` | `CC-BY-SA-4.0` | `LICENSE-<hash>` of `aula-models/spacy/pt_core_news_sm-3.8.0/` | `NOTICE-<hash>` |
//! | `aula-models/phonon/` | `Apache-2.0` | `LICENSE-<hash>` | `NOTICE-<hash>` |
//! | `aula-models/phonon/` | `CC-BY-NC-4.0` | `LICENSE-CC-BY-NC-4.0-<hash>` | `NOTICE-CC-BY-NC-4.0-<hash>` |
//! | `aula-models/spacy/<model>-3.8.0/` | The license of the model | `LICENSE-<hash>`, and `LICENSES_SOURCES-<hash>` for its training data | `NOTICE-<hash>` |
//! | `aula-ost/stems/` | `Apache-2.0` | `LICENSE-<hash>` | `NOTICE-<hash>` |
//! | `aula-voice/models/<family>/` | `Apache-2.0` | `LICENSE-<hash>` | `NOTICE-<hash>` |
//!
//! # The sources
//!
//! - **Phonon** (`aula-models/phonon/`): the weights, the tokenizer and the config of Phonon 31M (English, Apache-2.0) and of Phonon 40M (Portuguese and Spanish, CC BY-NC 4.0), the file of each voice, and `voices.jsonl`, the catalogue of the voices. No registry names them. Each row has a URL that is pinned by commit.
//! - **The G2P models** (`aula-models/g2p/`): `g2p_<language>-<hash>.safetensors` of `en`, `pt` and `es`. Each is an asset of its G2P release of [aula-voice](https://github.com/lucasavila00/aula-voice), with the same bytes. Its `NOTICE` is `crates/aula-voice-g2p/NOTICE-g2p_<language>`.
//! - **The taggers** (`aula-models/spacy/<model>-3.8.0/`): the weights and the labels of the taggers of spaCy's `pt_core_news_sm` 3.8.0 (CC BY-SA 4.0) and `es_core_news_sm` 3.8.0 (GPL-3.0). No registry names them, except the license text of CC BY-SA 4.0, which the G2P models use. Each row has a URL of this repository that is pinned by commit.
//! - **aula-voice** (`aula-voice/models/<family>/`): the weight file `aula-voice-<hash>.avw` of each aula voice. Each is an asset of the model release of aula-voice, with the same bytes. The releases are in the table below. To make it again, give `model.safetensors` and `config.json` of the release to `weight_file` of `crates/aula-voice-tts`. Then run `uv run --frozen python -m aula_voice.avw2 IN OUT` in aula-voice.
//! - **The music stems** (`aula-ost/stems/`): the 48 stems of the 3 tracks. Each is an asset of the release [`v0.2.0` of aula-ost](https://github.com/lucasavila00/aula-ost/releases/tag/v0.2.0), with the same bytes. The name of a stem on the host starts with its track; the release has the stems of `major-107` with no track in the name (`pad-0.wav`). `python -m aula_ost.build` at the commit of that release made them. The generator does not give the same bytes each time, so the release is the record.
//!
//! | Voice | Language | Family | Release |
//! | --- | --- | --- | --- |
//! | `aula/george` | en | `aula-voice-george` | `v0.0.12-george` |
//! | `aula/dora-pt` | pt-BR | `aula-voice-pt-br` | `v0.0.4-pt-br` |
//! | `aula/dora-es` | es | `aula-voice-es-419` | `v0.0.5-es-419` |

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
    let kept = hash(stem, 64) || stem.rsplit_once('-').is_some_and(|(_, last)| hash(last, 8));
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
            &format!("aula-mix/{}", "0a".repeat(32)),
            &format!("aula-mix/{}.mp4", "0a".repeat(32)),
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
