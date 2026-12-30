//! Reads `hosted.tsv`, the manifest of aula's host, into two tables: the files that a registry
//! names (the rows of the role `engine`: each key is `aula-cdn/<prefix><name>-<hash>.<ext>`, where
//! the hash is the first 8 hex digits of the SHA-256 of the file), and the SHA-256 of each key. For the tests of other
//! crates, it also writes the source of each file of the first table (`ENGINE_FILES`). It fails on a bad manifest: a header that is not the one of `docs/contracts/cdn.md`, a row with
//! another number of columns, a bad SHA-256, size or role, a row of the role `engine` with another
//! key, two rows with one key, rows that are not sorted by key, and two files of the first table
//! with one SHA-256.

use std::collections::BTreeSet;
use std::env;
use std::fmt::Write as _;
use std::fs;
use std::path::Path;

const HEADER: &str = "key\tsha256\tbytes\ttype\tlicense\tsource\trole";
/// The folder of the files that aula loads, and of the URL path of a CDN file.
const CDN: &str = "aula-cdn/";

/// The last part of `key`.
fn file_name(key: &str) -> &str {
    key.rsplit_once('/').map_or(key, |(_, name)| name)
}

/// True when `name` is `<name>-<hash>.<ext>`, or `<name>-<hash>` for a file with no extension,
/// where the hash is the first 8 digits of `sha256`.
fn has_hash(name: &str, sha256: &str) -> bool {
    let hash = format!("-{}", &sha256[..8]);
    let stem = match name.rsplit_once('.') {
        Some((stem, _)) if stem.ends_with(&hash) => stem,
        _ => name,
    };
    stem.strip_suffix(&hash).is_some_and(|name| !name.is_empty())
}

fn main() {
    println!("cargo::rerun-if-changed=hosted.tsv");
    let text = fs::read_to_string("hosted.tsv").expect("read hosted.tsv");
    let mut lines = text.lines();
    assert_eq!(
        lines.next(),
        Some(HEADER),
        "hosted.tsv: the first line must be the header {HEADER:?}"
    );
    let mut named = BTreeSet::new();
    let mut last = String::new();
    let (mut files, mut file_count) = (String::new(), 0);
    let mut sources = String::new();
    let (mut keys, mut key_count) = (String::new(), 0);
    for (index, line) in lines.enumerate() {
        let at = format!("hosted.tsv line {}", index + 2);
        let columns: Vec<&str> = line.split('\t').collect();
        let [key, sha256, bytes, kind, license, source, role] = columns[..] else {
            panic!("{at}: a row has 7 columns, separated by tabs");
        };
        assert!(
            sha256.len() == 64
                && sha256.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)),
            "{at}: the SHA-256 {sha256:?} is not 64 hex digits in lower case"
        );
        let bytes: u32 =
            bytes.parse().unwrap_or_else(|_| panic!("{at}: the size {bytes:?} is not a number"));
        assert!(
            !kind.is_empty() && !license.is_empty() && !source.is_empty(),
            "{at}: an empty column"
        );
        assert!(
            role == "engine" || role == "notice",
            "{at}: the role {role:?} is not engine or notice"
        );
        assert!(key > last.as_str(), "{at}: the rows are not sorted by key, or two have one key");
        last = key.to_owned();
        let hosted = key.strip_prefix(CDN);
        assert!(
            role != "engine" || (hosted.is_some() && has_hash(file_name(key), sha256)),
            "{at}: the role of {key} is engine, but the key is not aula-cdn/<prefix><name>-<hash>.<ext>"
        );
        let Some(key) = hosted else { continue };
        writeln!(keys, "    ({key:?}, {sha256:?}),").expect("write the table of the keys");
        key_count += 1;
        assert!(key.contains('/'), "{at}: the key {key} has no folder");
        if role == "engine" {
            assert!(named.insert(sha256.to_owned()), "{at}: a second file of the SHA-256 {sha256}");
            writeln!(files, "    Pin {{ key: {key:?}, bytes: {bytes}, sha256: {sha256:?} }},")
                .expect("write the table of the files");
            writeln!(sources, "    ({sha256:?}, {source:?}),")
                .expect("write the table of the sources");
            file_count += 1;
        }
    }
    let out = Path::new(&env::var("OUT_DIR").expect("OUT_DIR")).join("hosted.rs");
    fs::write(
        out,
        format!(
            "/// The files that a registry names: the rows of the role `engine` at\n\
             /// `aula-cdn/<prefix><name>-<hash>.<ext>`.\n\
             const HOSTED: [Pin; {file_count}] = [\n{files}];\n\n\
             /// The SHA-256 and the source of each file that a registry names.\n\
             #[cfg(feature = \"test-support\")]\n\
             pub const ENGINE_FILES: &[(&str, &str)] = &[\n{sources}];\n\n\
             /// The key and the SHA-256 of each row at `aula-cdn/<key>`, sorted by key.\n\
             static KEYS: [(&str, &str); {key_count}] = [\n{keys}];\n"
        ),
    )
    .expect("write hosted.rs");
}
