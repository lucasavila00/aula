//! aula's host is in one place (ADR 38): its origin is `HOSTED_ORIGIN` of this crate, and each of
//! its files is a row of `hosted.tsv`, which the registry files of `aula-voices` and `aula-music-library` name by SHA-256. The
//! tests read every tracked file (`git ls-files`, with no CHANGELOG.md): no other file has the host
//! name, a SHA-256 of the manifest or a key of it. No network.

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use aula_cdn::HOSTED_ORIGIN;

const MANIFEST: &str = "crates/aula-cdn/hosted.tsv";

/// The files that may name the host: the constant, the
/// links to the website of the videos (each one is `<origin>/en/`, `/pt-br/` or `/es/`), and the config files of the frontend server of aula-cloud, which
/// has no built-in value for its setting `cdnUrl` (ADR 76).
const MAY_NAME_THE_HOST: [&str; 5] = [
    "crates/aula-cdn/src/lib.rs",
    "packages/aula-method/METHOD.md",
    "crates/aula-cloud-bff/example/aula-cloud-bff.jsonc",
    "deploy/one-vm/aula-cloud-bff.jsonc",
    "compose.yaml",
];

/// The files that may name a file of the manifest: the manifest and the registry files.
const MAY_NAME_A_FILE: [&str; 4] = [
    MANIFEST,
    "crates/aula-voices/src/voices.rs",
    "crates/aula-voices/src/text_models.rs",
    "crates/aula-music-library/src/lib.rs",
];

fn root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../..")
}

/// The text of each tracked file, with no CHANGELOG.md and no binary file.
fn tracked_texts() -> Vec<(String, String)> {
    let listed = Command::new("git")
        .args(["ls-files", "-z"])
        .current_dir(root())
        .output()
        .expect("run git ls-files");
    assert!(listed.status.success(), "git ls-files failed");
    String::from_utf8(listed.stdout)
        .expect("file names are text")
        .split('\0')
        .filter(|file| !file.is_empty() && !file.ends_with("CHANGELOG.md"))
        .filter_map(|file| {
            // A tracked file that the work tree has deleted is not read.
            let bytes = fs::read(root().join(file)).ok()?;
            let text = String::from_utf8(bytes).ok()?;
            (!text.contains('\0')).then(|| (file.to_owned(), text))
        })
        .collect()
}

#[test]
fn only_the_constant_the_website_links_and_the_settings_name_the_host() {
    let host = HOSTED_ORIGIN.strip_prefix("https://").expect("an https origin");
    let texts = tracked_texts();
    let naming: Vec<&str> = texts
        .iter()
        .filter(|(file, text)| text.contains(host) && !MAY_NAME_THE_HOST.contains(&file.as_str()))
        .map(|(file, _)| file.as_str())
        .collect();
    assert!(naming.is_empty(), "these files name aula's host: {naming:?}");
    let method = &texts.iter().find(|(file, _)| file == MAY_NAME_THE_HOST[1]).expect("METHOD.md").1;
    for rest in method.split(host).skip(1) {
        assert!(
            ["/en/", "/pt-br/", "/es/"].iter().any(|link| rest.starts_with(link)),
            "METHOD.md names aula's host outside a link to the website: {}",
            rest.chars().take(40).collect::<String>()
        );
    }
}

/// True when `text` has 64 hex digits in lower case in a row that `named` accepts.
fn has_sha(text: &str, named: impl Fn(&str) -> bool) -> bool {
    let bytes = text.as_bytes();
    let hex = |b: &u8| b.is_ascii_digit() || (b'a'..=b'f').contains(b);
    let mut start = 0;
    while start < bytes.len() {
        if !hex(&bytes[start]) {
            start += 1;
            continue;
        }
        let end = start + bytes[start..].iter().take_while(|b| hex(b)).count();
        if end - start >= 64 && (start..=end - 64).any(|at| named(&text[at..at + 64])) {
            return true;
        }
        start = end;
    }
    false
}

#[test]
fn only_the_manifest_and_the_registry_files_name_a_file_of_the_host() {
    let texts = tracked_texts();
    let manifest = &texts.iter().find(|(file, _)| file == MANIFEST).expect("the manifest").1;
    let rows: Vec<Vec<&str>> = manifest
        .lines()
        .skip(1)
        .filter(|line| !line.is_empty())
        .map(|line| line.split('\t').collect())
        .collect();
    let shas: Vec<&str> = rows.iter().map(|row| row[1]).collect();
    // A key without a SHA-256 in it (a notice, a file of a release folder).
    let keys: Vec<&str> =
        rows.iter().map(|row| row[0]).filter(|key| !has_sha(key, |_| true)).collect();
    let naming: Vec<&str> = texts
        .iter()
        .filter(|(file, _)| !MAY_NAME_A_FILE.contains(&file.as_str()))
        .filter(|(_, text)| {
            has_sha(text, |sha| shas.contains(&sha)) || keys.iter().any(|key| text.contains(key))
        })
        .map(|(file, _)| file.as_str())
        .collect();
    assert!(naming.is_empty(), "these files name a file of aula's host: {naming:?}");
}
