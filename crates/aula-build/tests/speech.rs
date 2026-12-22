//! The voices in the isolate give the bytes that they give in Node.

mod support;

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;

use aula_build::Program;
use support::host;

/// The files in `folder`, by their name.
fn read_folder(folder: &Path) -> BTreeMap<String, Vec<u8>> {
    fs::read_dir(folder)
        .expect("the folder is there")
        .map(|entry| {
            let entry = entry.expect("the folder reads");
            let name = entry.file_name().into_string().expect("a name in UTF-8");
            (name, fs::read(entry.path()).expect("the file reads"))
        })
        .collect()
}

#[test]
fn the_voices_speak_as_in_node() {
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../..");
    let out = PathBuf::from(env!("CARGO_TARGET_TMPDIR")).join("speech");
    let _ = fs::remove_dir_all(&out);
    let made = Command::new("node")
        .arg(root.join("packages/dev-scripts/build-host/speech-fixture.ts"))
        .arg(&out)
        .status()
        .expect("node is on PATH");
    assert!(made.success(), "speech-fixture.ts: {made}");

    let modules: BTreeMap<String, String> = read_folder(&out.join("modules"))
        .into_iter()
        .map(|(name, source)| (name, String::from_utf8(source).expect("a module in UTF-8")))
        .collect();
    let program = Program {
        modules: &modules,
        entry: "speech.js",
        memory: 2 << 30,
        time: Duration::from_secs(120),
    };
    let out = out.canonicalize().expect("the folder is there");
    let args = ["files", "isolate"].map(|name| out.join(name).display().to_string());
    let (host, output) = host(&[&out]);
    let code = program.run(&args, host).unwrap_or_else(|error| panic!("{error}"));
    assert_eq!(code, 0, "{}", output.stderr.borrow());

    let (isolate, node) = (read_folder(&out.join("isolate")), read_folder(&out.join("node")));
    assert_eq!(node.len(), 4);
    assert_eq!(isolate.keys().collect::<Vec<_>>(), node.keys().collect::<Vec<_>>());
    for (name, bytes) in &node {
        assert!(isolate[name] == *bytes, "{name} is not the file of Node");
    }
}
