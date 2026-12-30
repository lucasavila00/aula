//! All the tests of this folder, in one program. Each test program contains V8 (200 MB), and each change of the crate links it
//! again. A new file of tests needs a line here: Cargo looks for no other file. A test below fails when a line is missing.

mod command;
#[path = "support/empty.rs"]
mod empty;
mod files;
mod graph;
mod isolate;
mod isolates;
mod kept;
mod load;
mod network;
#[path = "support/opened.rs"]
mod opened;
#[path = "support/project.rs"]
mod project;
#[path = "support/runs.rs"]
mod runs;
#[path = "support/seen.rs"]
mod seen;
#[path = "support/steps.rs"]
mod steps;
#[path = "support/stop.rs"]
mod stop;
mod support;
#[path = "support/tls.rs"]
mod tls;
mod types;
mod update;

use std::fs;
use std::path::Path;

/// The tests of a file with no line here do not run.
#[test]
fn each_file_of_tests_has_its_line_in_all_rs() {
    let folder = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests");
    for file in fs::read_dir(folder).expect("the folder of the tests") {
        let path = file.expect("a file of the folder").path();
        let name = path.file_stem().and_then(|name| name.to_str()).expect("a name");
        if path.extension().is_none_or(|end| end != "rs") || name == "all" {
            continue;
        }
        let line = format!("mod {name};");
        assert!(
            include_str!("all.rs").lines().any(|one| one == line),
            "the tests of crates/aula-runtime/tests/{name}.rs do not run: add the line `{line}` to \
             crates/aula-runtime/tests/all.rs"
        );
    }
}
