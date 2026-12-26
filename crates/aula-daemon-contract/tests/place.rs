//! The folder and the files of a daemon, and the build id of its program.

use std::collections::BTreeMap;
use std::io::ErrorKind;
use std::os::unix::fs::{PermissionsExt, symlink};
use std::path::{Path, PathBuf};
use std::{env, fs, process};

use aula_daemon_contract::{Place, build_id};

/// A new folder of the test `test`, for `XDG_RUNTIME_DIR`.
fn runtime(test: &str) -> (PathBuf, BTreeMap<String, String>) {
    let runtime = env::temp_dir().join(format!("aula-place-{test}-{}", process::id()));
    fs::create_dir(&runtime).expect("a folder");
    let variables = [("XDG_RUNTIME_DIR".to_owned(), runtime.display().to_string())].into();
    (runtime, variables)
}

const ID: &str = "0123456789abcdef0123";

#[test]
fn the_folder_is_for_the_user_only() {
    let (runtime, variables) = runtime("own");
    let place = Place::of(&variables, Path::new("/nonexistent"), ID).expect("a place");
    place.make_folder().expect("a folder");
    let mode = fs::metadata(runtime.join("aula")).expect("a folder").permissions().mode();
    assert_eq!(mode & 0o777, 0o700);
    place.make_folder().expect("the same folder");
    fs::remove_dir_all(&runtime).expect("the folder goes");
}

#[test]
fn a_folder_that_others_can_reach_is_refused() {
    let (runtime, variables) = runtime("others");
    let place = Place::of(&variables, Path::new("/nonexistent"), ID).expect("a place");
    let refused = || place.make_folder().expect_err("no folder").kind();
    let at = runtime.join("aula");
    fs::create_dir(&at).expect("a folder");
    fs::set_permissions(&at, fs::Permissions::from_mode(0o755)).expect("the rights change");
    assert_eq!(refused(), ErrorKind::PermissionDenied);
    fs::remove_dir(&at).expect("the folder goes");
    let real = runtime.join("real");
    fs::create_dir(&real).expect("a folder");
    fs::set_permissions(&real, fs::Permissions::from_mode(0o700)).expect("the rights change");
    symlink(&real, &at).expect("a link");
    assert_eq!(refused(), ErrorKind::PermissionDenied);
    fs::remove_dir_all(&runtime).expect("the folder goes");
}

#[test]
fn the_files_of_a_daemon_have_the_build_id_in_their_names() {
    let of = |runtime: &str, temp: &str| {
        let variables = [("XDG_RUNTIME_DIR".to_owned(), runtime.to_owned())].into();
        Place::of(&variables, Path::new(temp), ID)
    };
    let place = of("/run/1", "/tmp").expect("a place");
    assert_eq!(place.socket, Path::new("/run/1/aula/daemon-0123456789abcdef.sock"));
    assert_eq!(place.lock, Path::new("/run/1/aula/daemon-0123456789abcdef.lock"));
    assert_eq!(place.log, Path::new("/run/1/aula/daemon-0123456789abcdef.log"));
    // With no variable, it is in the temporary folder.
    let socket = of("", "/tmp").expect("a place").socket;
    assert_eq!(socket.parent().and_then(Path::parent), Some(Path::new("/tmp")));
    let error = of(&"/a".repeat(50), "/tmp").expect_err("a long path");
    assert_eq!(error.kind(), ErrorKind::InvalidInput);
}

#[test]
fn a_program_has_a_build_id_and_a_text_has_none() {
    let id = build_id(&env::current_exe().expect("this program")).expect("an id");
    assert!(id.len() >= 32 && id.chars().all(|digit| digit.is_ascii_hexdigit()), "{id}");
    let text = Path::new(env!("CARGO_MANIFEST_DIR")).join("Cargo.toml");
    assert_eq!(build_id(&text).expect_err("no id").kind(), ErrorKind::InvalidData);
}
