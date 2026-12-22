//! The engine, the renderer and the voices in the isolate give the bytes that the Node CLI gives.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;

use aula_build::{Build, Files};

fn read_folder(folder: &Path) -> Files {
    fs::read_dir(folder)
        .expect("the fixture has the folder")
        .map(|entry| {
            let entry = entry.expect("the folder reads");
            let name = entry.file_name().into_string().expect("a name in UTF-8");
            (name, fs::read(entry.path()).expect("the file reads"))
        })
        .collect()
}

#[test]
fn the_thumbnail_and_the_speech_are_those_of_node() {
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../..");
    let out = PathBuf::from(env!("CARGO_TARGET_TMPDIR")).join("build-host");
    let _ = fs::remove_dir_all(&out);
    let made = Command::new("node")
        .arg(root.join("packages/dev-scripts/build-host/fixture.ts"))
        .arg(&out)
        .status()
        .expect("node is on PATH");
    assert!(made.success(), "fixture.ts: {made}");

    let modules: BTreeMap<String, String> = read_folder(&out.join("modules"))
        .into_iter()
        .map(|(name, source)| (name, String::from_utf8(source).expect("a module in UTF-8")))
        .collect();
    let build = Build {
        modules: &modules,
        entry: "entry.js",
        function: "build",
        memory: 2 << 30,
        time: Duration::from_secs(120),
    };
    let files = build
        .run(read_folder(&out.join("files")), |line| println!("{line}"))
        .unwrap_or_else(|error| panic!("{error}"));

    let node = read_folder(&out.join("node"));
    assert_eq!(files.keys().collect::<Vec<_>>(), node.keys().collect::<Vec<_>>());
    for (name, bytes) in &node {
        assert!(!bytes.is_empty());
        assert!(files[name] == *bytes, "{name} is not the file of Node");
    }
}
