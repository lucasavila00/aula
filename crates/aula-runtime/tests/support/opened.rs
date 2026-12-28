//! The host of a run that opens a project.

use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU32, Ordering};

use aula_runtime::Folders;

use crate::project::{THEME, aula_json};
use crate::support::{Output, TestHost, host};

/// A new folder with the project of the test `name`, whose videos `ids` have one chapter, `index.ts`: each call has its own, so no run reads a file while another one
/// writes it.
pub fn folder(name: &str, ids: &[&str]) -> PathBuf {
    static CALLS: AtomicU32 = AtomicU32::new(0);
    let call = CALLS.fetch_add(1, Ordering::Relaxed);
    let folder =
        PathBuf::from(env!("CARGO_TARGET_TMPDIR")).join("steps").join(format!("{name}-{call}"));
    fs::create_dir_all(&folder).expect("the folder is made");
    let videos: Vec<_> = ids.iter().map(|id| (*id, &["index.ts"][..])).collect();
    let json = aula_json(&videos);
    for (name, text) in [("aula.json", &*json), THEME, ("index.ts", "export default {};\n")] {
        fs::write(folder.join(name), text).expect("the file is written");
    }
    folder
}

/// The host of a run in a new project of the test `name` with the videos `ids` (`folder`). The code reaches only the project.
pub fn host_in(name: &str, ids: &[&str]) -> (TestHost, Output) {
    let project = folder(name, ids);
    let files = Folders::open([&project]).expect("the folder opens");
    let (mut host, output) = host(files);
    host.cwd = project.display().to_string();
    (host, output)
}
