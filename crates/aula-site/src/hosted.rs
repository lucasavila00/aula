//! aula's host: its origin, and the files of `hosted.tsv` (the manifest of every file of the host,
//! `docs/adr/38-asset-host.md`) that are at `<prefix><sha256>/<name>`. A registry (the voices, the
//! taggers, the stems) names a file by its SHA-256 with [`hosted`]: a file that is not in the
//! manifest with the role `engine` does not compile.

use crate::catalog::Pin;

/// The origin of aula's host. Every URL of a hosted file is this origin, or the `cloud` of
/// `aula.json`, and a key of the manifest.
pub const HOSTED_ORIGIN: &str = "https://aula.lucasavila.com";

/// A file of the manifest at `<prefix><sha256>/<name>`, and whether its role is `engine` (a
/// registry names it) or `notice` (nothing loads it).
pub(crate) struct Row {
    pub(crate) pin: Pin,
    pub(crate) engine: bool,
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

#[cfg(test)]
mod tests {
    use std::collections::BTreeSet;

    use super::*;
    use crate::catalog;
    use crate::stems;
    use crate::taggers;

    #[test]
    fn a_language_a_voice_a_tagger_or_a_track_names_each_file_of_the_role_engine() {
        let mut named = BTreeSet::new();
        for voice in catalog::voices() {
            named.extend(voice.all_files().into_iter().map(|file| file.sha256));
        }
        for (_, tagger) in taggers::taggers() {
            named.extend(tagger.files().into_iter().map(|file| file.sha256));
        }
        for track in stems::tracks() {
            for instrument in track.instruments {
                named.extend(instrument.takes.iter().map(|take| take.sha256.to_owned()));
            }
        }
        let unnamed: Vec<&str> = HOSTED
            .iter()
            .filter(|row| row.engine && !named.contains(row.pin.sha256))
            .map(|row| row.pin.sha256)
            .collect();
        assert!(
            unnamed.is_empty(),
            "hosted.tsv has files of the role engine that no registry names: {unnamed:?}"
        );
    }
}
