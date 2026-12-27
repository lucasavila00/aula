//! The host of a run that opens a project.

use std::fs;
use std::path::{Path, PathBuf};

use aula_runtime::Folders;

use crate::project::PROJECT;
use crate::support::{Output, TestHost, host};

/// The folder of the project of the test `name`.
pub fn folder(name: &str) -> PathBuf {
    let folder = PathBuf::from(env!("CARGO_TARGET_TMPDIR")).join("steps").join(name);
    fs::create_dir_all(&folder).expect("the folder is made");
    for (name, text) in PROJECT.into_iter().chain([("index.ts", "export default {};\n")]) {
        fs::write(folder.join(name), text).expect("the file is written");
    }
    folder
}

/// The host of a run in the project of the test `name`. The code reaches the project and `more`.
pub fn host_in(name: &str, more: &[&Path]) -> (TestHost, Output) {
    let project = folder(name);
    let files = Folders::open([&[&*project], more].concat()).expect("the folders open");
    let (mut host, output) = host(files);
    host.cwd = project.display().to_string();
    (host, output)
}
