//! Reads `hosted.tsv`, the manifest of aula's host, into a table of the files that are at
//! `<prefix><sha256>/<name>` (`hosted::HOSTED`). It fails on a bad manifest: a header that is not
//! the one of `docs/adr/38-asset-host.md`, a row with another number of columns, a bad SHA-256, size or
//! role, two rows with one key, rows that are not sorted by key, a row with the role `engine`
//! whose key is not `<prefix><sha256>/<name>`, and two such rows with one SHA-256.

use std::collections::BTreeSet;
use std::env;
use std::fmt::Write as _;
use std::fs;
use std::path::Path;

const HEADER: &str = "key\tsha256\tbytes\ttype\tlicense\tsource\trole";

fn main() {
    println!("cargo::rerun-if-changed=hosted.tsv");
    let text = fs::read_to_string("hosted.tsv").expect("read hosted.tsv");
    let mut lines = text.lines();
    assert_eq!(
        lines.next(),
        Some(HEADER),
        "hosted.tsv: the first line must be the header {HEADER:?}"
    );
    let mut keys = BTreeSet::new();
    let mut named = BTreeSet::new();
    let mut last = String::new();
    let mut table = String::new();
    let mut count = 0;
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
        assert!(keys.insert(key.to_owned()), "{at}: a second row of the key {key}");
        assert!(key > last.as_str(), "{at}: the rows are not sorted by key");
        last = key.to_owned();
        let (folder, name) =
            key.rsplit_once('/').unwrap_or_else(|| panic!("{at}: the key {key} has no folder"));
        match folder.strip_suffix(sha256).filter(|prefix| prefix.ends_with('/')) {
            Some(prefix) => {
                assert!(
                    named.insert(sha256.to_owned()),
                    "{at}: a second row at <prefix>{sha256}/<name>"
                );
                let engine = role == "engine";
                writeln!(
                    table,
                    "    Row {{ pin: Pin {{ prefix: {prefix:?}, name: {name:?}, bytes: {bytes}, sha256: {sha256:?} }}, engine: {engine} }},"
                )
                .expect("write the table");
                count += 1;
            }
            None => assert_eq!(
                role, "notice",
                "{at}: a row of the role engine is at <prefix><sha256>/<name>"
            ),
        }
    }
    let out = Path::new(&env::var("OUT_DIR").expect("OUT_DIR")).join("hosted.rs");
    fs::write(out, format!("/// The files of the manifest at `<prefix><sha256>/<name>`.\npub const HOSTED: [Row; {count}] = [\n{table}];\n"))
        .expect("write hosted.rs");
}
