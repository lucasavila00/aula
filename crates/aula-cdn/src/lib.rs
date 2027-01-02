//! # What it is
//!
//! The list of the files on aula's host, as the lock file of a package manager: the address, the size and the hash of each one.
//! aula does not ship its large files in npm: the voices, the models that read a text, and the music. The list is `hosted.tsv`.
//! For each file it has its key (its path on the host), its size, its SHA-256, its license and its source.
//!
//! It knows the words of a list of files: host, key, hash, cache, license.
//!
//! # What it refuses
//!
//! - **What a file is for.** The name of a voice or of an instrument looks right here, because each one has a file, but
//!   `aula-voices` and `aula-sound` have it.
//! - **A connection, in its library.** A page also gets the library, and it cannot have the network code of the programs. A program
//!   gives the bytes of its answer to `Download`.
//!
//! # What it exports
//!
//! | Concept | Why it is here |
//! | --- | --- |
//! | `hosted` and `Pin`: a file of the list, by its SHA-256 | A crate names its file in a constant. A file that is not in the list is then a compile error, and not a failed download on the computer of a person |
//! | `hosted_file` and `HostedFile`: the URL of a file, its place in the asset cache, and its path in a site | The same file can come from aula's host, from an aula-cloud install or from the site itself. All programs must make the same URL and the same path |
//! | `hosted_key`: a file of the list, by its key | A mirror of the host gets the key from a request. It must send no request for a key that is not in the list, and it needs the full SHA-256 to check the download |
//! | `Download`: the place of a file in the asset cache, while a program downloads it. Not in WebAssembly | Two programs, or two builds, can need the same file at the same moment. One downloads it, with the check of its hash, and the others wait (`cached-dag`) |
//! | `HOSTED_ORIGIN` | The one place with the address of the host |
//! | `asset_cache` and `CDN_FOLDER` | Where the asset cache of a person is, and the folder of these files in it. Each program and each test must find the same files |
//! | `never_changes` and `IMMUTABLE` | A browser can keep a file that never changes: each file of the list, and each file with a hash in its name. The host and a mirror must decide this in the same way |
//!
//! Only for tests, with the feature `test-support`: `ENGINE_FILES`, the SHA-256 and the source of each file that aula must name.
//!
//! The program of the crate has the commands below. A person runs them, and `hosted.yml` runs `public`.
//!
//! # What it does not do
//!
//! | Work | Who does it |
//! | --- | --- |
//! | Which file a voice or a text model has | `aula-voices` |
//! | Which file an instrument has | `aula-sound` |
//! | Send the request for a file when aula needs it | `aula-runtime`, and the build server of aula-cloud |
//!
//! # The program
//!
//! | Command  | What it does |
//! | -------- | ------------ |
//! | `fetch`  | Gets each row into the asset cache (`cdn/<sha256>/<name>`), and checks its size and SHA-256. It uses `Download`, so a file at its place is complete. |
//! | `public` | Gets each row from the public host at its key, and checks its status, its size, its SHA-256, its `Content-Type`, and the immutable `Cache-Control` of each row at `aula-cdn/<key>`. It uses no key. `hosted.yml` runs it. |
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
//! 3. Run `cargo run -p aula-cdn -- fetch` when the source is a URL. For another source, put the file in the asset cache at `cdn/<sha256>/<name>-<hash>.<ext>`.
//! 4. Name it in its registry file with `hosted("<sha256>")`.
//! 5. Run `cargo run -p aula-cdn -- upload`. It needs the rclone remote `r2-assets` with a key of the bucket.
//! 6. Run `gh workflow run hosted.yml`.
//!
//! A row is never removed. Only its `role` changes, to `notice`, when no registry names the file any more. The source of a file of this repository is its URL at a commit.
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
//! - **The taggers** (`aula-models/spacy/<model>-3.8.0/`): the weights and the labels of the taggers of spaCy's `pt_core_news_sm` 3.8.0 (CC BY-SA 4.0) and `es_core_news_sm` 3.8.0 (GPL-3.0). No registry names them. The license text of CC BY-SA 4.0 is also that of the G2P models. Each row has a URL of this repository that is pinned by commit.
//! - **aula-voice** (`aula-voice/models/<family>/`): the weight file `aula-voice-<hash>.avw` of each aula voice. Each is an asset of the model release of aula-voice, with the same bytes. To make it again, give `model.safetensors` and `config.json` of the release to `weight_file` of `crates/aula-voice-tts`. Then run `uv run --frozen python -m aula_voice.avw2 IN OUT` in aula-voice.
//! - **The music stems** (`aula-ost/stems/`): the 48 stems of the 3 tracks. Each is an asset of the release [`v0.2.0` of aula-ost](https://github.com/lucasavila00/aula-ost/releases/tag/v0.2.0), with the same bytes. The name of a stem on the host starts with its track; the release has the stems of `major-107` with no track in the name (`pad-0.wav`). `python -m aula_ost.build` at the commit of that release made them. The generator does not give the same bytes each time, so the release is the record.

use std::ffi::OsString;
use std::path::{Path, PathBuf};

#[cfg(not(target_arch = "wasm32"))]
mod download;

#[cfg(not(target_arch = "wasm32"))]
pub use download::Download;

/// The origin of aula's host. Every URL of a hosted file is `<origin>/aula-cdn/<key>`, where the
/// origin is this one or the `cloud` of `aula.json`.
pub const HOSTED_ORIGIN: &str = "https://aula.lucasavila.com";

/// A file of the manifest that aula names: a row of the role `engine`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Pin {
    /// Its key: its path on the host, below `aula-cdn/` (`aula-ost/stems/major-125-pad-0-<hash>.wav`).
    pub key: &'static str,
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

/// The folder of the hosted files on their host, and of their copies in a site.
const SITE_CDN: &str = "aula-cdn/";

/// The asset cache of a person: the folder that the environment variable `AULA_CACHE` gives (`variable`), or
/// `.cache/aula/assets` in the home folder `home`. An empty variable is as one that is not there.
pub fn asset_cache(variable: Option<OsString>, home: &Path) -> PathBuf {
    let folder = variable.filter(|folder| !folder.is_empty());
    folder.map_or_else(|| home.join(".cache/aula/assets"), PathBuf::from)
}

/// The folder of the hosted files in the asset cache.
pub const CDN_FOLDER: &str = "cdn/";

/// A hosted file at the origin that a program or a page loads it from.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct HostedFile {
    /// The origin of aula's host or of an aula-cloud install, with no `/` at the end.
    pub origin: String,
    /// Its key: its path on the origin, below `aula-cdn/`.
    pub key: String,
    /// Its SHA-256, in hex.
    pub sha256: String,
}

impl HostedFile {
    /// Its URL: `<origin>/aula-cdn/<key>` (ADR 38).
    pub fn url(&self) -> String {
        format!("{}/{}", self.origin, self.site_path())
    }

    /// The path of its copy in a site (`aula build --copy-cdn`): `aula-cdn/<key>`.
    pub fn site_path(&self) -> String {
        format!("{SITE_CDN}{}", self.key)
    }

    /// Its place in the asset cache: `cdn/<sha256>/<name>`.
    pub fn cache_path(&self) -> String {
        let name = self.key.rsplit('/').next().unwrap_or(&self.key);
        format!("{CDN_FOLDER}{}/{name}", self.sha256)
    }
}

/// `file` at the aula-cloud install `cloud` (the `cloud` field of `aula.json`), or at aula's host. The install gets a
/// file that it does not have from the same path on aula's host.
pub fn hosted_file(file: &Pin, cloud: Option<&str>) -> HostedFile {
    HostedFile {
        origin: cloud.unwrap_or(HOSTED_ORIGIN).to_owned(),
        key: file.key.to_owned(),
        sha256: file.sha256.to_owned(),
    }
}

/// The file at `<origin>/aula-cdn/<key>`, or `None` when the manifest has no such key. It finds each row below `aula-cdn/`,
/// also one of the role `notice`: a mirror also serves the license texts, and the files that only older releases load.
pub fn hosted_key(key: &str, origin: &str) -> Option<HostedFile> {
    let sha256 = sha256_of(key)?.to_owned();
    Some(HostedFile { origin: origin.to_owned(), key: key.to_owned(), sha256 })
}

/// The SHA-256 of the row at `aula-cdn/<key>`.
fn sha256_of(key: &str) -> Option<&'static str> {
    let at = KEYS.binary_search_by(|(one, _)| one.cmp(&key)).ok()?;
    Some(KEYS[at].1)
}

/// The `Cache-Control` of a file that never changes, for anyone.
pub const IMMUTABLE: &str = "public, max-age=31536000, immutable";

/// True when the file at `path` (with no `/` at its start) of aula's host or of an aula-cloud install never changes. A path
/// `aula-cdn/<key>` is a row of the manifest, and a row never gets other bytes, also when its key has no hash. Each other file
/// needs a hash in its name (ADR 44).
pub fn never_changes(path: &str) -> bool {
    match path.strip_prefix(SITE_CDN) {
        Some(key) => sha256_of(key).is_some(),
        None => has_hash(path),
    }
}

/// True when the name of the file at `path` has a hash of its content: the full SHA-256, or its first 8 digits after a `-`.
fn has_hash(path: &str) -> bool {
    let name = path.rsplit('/').next().unwrap_or(path);
    let stem = name.rsplit_once('.').map_or(name, |(stem, _)| stem);
    let hash = |text: &str, digits: usize| {
        text.len() == digits && text.bytes().all(|digit| matches!(digit, b'0'..=b'9' | b'a'..=b'f'))
    };
    hash(stem, 64) || stem.rsplit_once('-').is_some_and(|(_, last)| hash(last, 8))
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
    fn a_key_finds_each_row_of_the_cdn_folder_of_each_role() {
        let mut roles = std::collections::BTreeSet::new();
        for row in include_str!("../hosted.tsv").lines().skip(1) {
            let columns: Vec<_> = row.split('\t').collect();
            let Some(key) = columns[0].strip_prefix(SITE_CDN) else { continue };
            let file = hosted_key(key, "https://a.example").unwrap();
            assert_eq!(file.url(), format!("https://a.example/{}", columns[0]));
            assert_eq!(file.sha256, columns[1]);
            assert!(never_changes(columns[0]), "{}", columns[0]);
            roles.insert(columns[6]);
        }
        assert_eq!(roles.into_iter().collect::<Vec<_>>(), ["engine", "notice"]);
        assert_eq!(hosted_key("not/in/the-manifest.bin", HOSTED_ORIGIN), None);
        assert!(!never_changes("aula-cdn/not/in/the-manifest-0a1b2c3d.bin"));
    }

    #[test]
    fn another_file_never_changes_only_with_a_hash_at_the_end_of_its_name() {
        for path in [
            "aula-npm/assets/index-0a1b2c3d.js",
            "v/code/index.js-0a1b2c3d.map",
            "LICENSE-0a1b2c3d",
            &format!("aula-mix/{}", "0a".repeat(32)),
            &format!("aula-mix/{}.mp4", "0a".repeat(32)),
        ] {
            assert!(never_changes(path), "{path}");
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
            assert!(!never_changes(path), "{path}");
        }
    }
}
