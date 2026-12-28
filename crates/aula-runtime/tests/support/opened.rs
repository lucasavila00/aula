//! The host of a run that opens a project.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};

use aula_runtime::Folders;
use serde_json::json;

use crate::project::PROJECT;
use crate::support::{Output, TestHost, host};

/// A new folder with the project of the test `name`: each call has its own, so no run reads a file while another one
/// writes it.
pub fn folder(name: &str) -> PathBuf {
    static CALLS: AtomicU32 = AtomicU32::new(0);
    let call = CALLS.fetch_add(1, Ordering::Relaxed);
    let folder =
        PathBuf::from(env!("CARGO_TARGET_TMPDIR")).join("steps").join(format!("{name}-{call}"));
    fs::create_dir_all(&folder).expect("the folder is made");
    for (name, text) in PROJECT.into_iter().chain([("index.ts", "export default {};\n")]) {
        fs::write(folder.join(name), text).expect("the file is written");
    }
    folder
}

/// The host of a run in a new project of the test `name`. The code reaches the project and `more`.
pub fn host_in(name: &str, more: &[&Path]) -> (TestHost, Output) {
    let project = folder(name);
    let files = Folders::open([&[&*project], more].concat()).expect("the folders open");
    let (mut host, output) = host(files);
    host.cwd = project.display().to_string();
    (host, output)
}

/// The host of a run in a new project of the test `name`, with the videos `ids`.
pub fn host_with(name: &str, ids: &[&str]) -> (TestHost, Output) {
    let (host, output) = host_in(name, &[]);
    let video = |id| json!({ "id": id, "title": id, "music": false, "theme": "index.ts", "thumbnail": "index.ts", "chapters": ["index.ts"] });
    let videos: Vec<_> = ids.iter().map(video).collect();
    let playlists = json!([{ "id": "all", "title": "All", "videos": videos }]);
    let text =
        json!({ "theme": "theme.ts", "language": "en", "title": "All", "playlists": playlists });
    let file = Path::new(&host.cwd).join("aula.json");
    fs::write(file, text.to_string()).expect("the file is written");
    (host, output)
}
