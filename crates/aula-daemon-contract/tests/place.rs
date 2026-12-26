//! The folder and the files of a daemon, and the build id of its program.

use std::collections::BTreeMap;
use std::io::ErrorKind;
use std::os::unix::fs::{PermissionsExt, symlink};
use std::path::{Path, PathBuf};
use std::{env, fs, process};

use aula_daemon_contract::{Place, build_id, folder};

/// A new folder of the test `test`, for `XDG_RUNTIME_DIR`.
fn runtime(test: &str) -> (PathBuf, BTreeMap<String, String>) {
    let runtime = env::temp_dir().join(format!("aula-place-{test}-{}", process::id()));
    fs::create_dir(&runtime).expect("a folder");
    let variables = [("XDG_RUNTIME_DIR".to_owned(), runtime.display().to_string())].into();
    (runtime, variables)
}

#[test]
fn the_folder_is_for_the_user_only() {
    let (runtime, variables) = runtime("own");
    let made = folder(&variables, Path::new("/nonexistent")).expect("a folder");
    assert_eq!(made, runtime.join("aula"));
    assert_eq!(fs::metadata(&made).expect("a folder").permissions().mode() & 0o777, 0o700);
    assert_eq!(folder(&variables, Path::new("/nonexistent")).expect("the same folder"), made);
    // With no variable, it is in the temporary folder.
    let other = folder(&BTreeMap::new(), &runtime).expect("a folder");
    assert_eq!(other.parent(), Some(&*runtime));
    fs::remove_dir_all(&runtime).expect("the folder goes");
}

#[test]
fn a_folder_that_others_can_reach_is_refused() {
    let (runtime, variables) = runtime("others");
    let refused = || folder(&variables, Path::new("/nonexistent")).expect_err("no folder").kind();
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
    let place = Place::of(Path::new("/run/aula"), "0123456789abcdef0123").expect("a place");
    assert_eq!(place.socket, Path::new("/run/aula/daemon-0123456789abcdef.sock"));
    assert_eq!(place.lock, Path::new("/run/aula/daemon-0123456789abcdef.lock"));
    assert_eq!(place.log, Path::new("/run/aula/daemon-0123456789abcdef.log"));
    let long = Path::new("/").join("a".repeat(100));
    let error = Place::of(&long, "0123").expect_err("a long path");
    assert_eq!(error.kind(), ErrorKind::InvalidInput);
}

#[test]
fn a_program_has_a_build_id_and_a_text_has_none() {
    let id = build_id(&env::current_exe().expect("this program")).expect("an id");
    assert!(id.len() >= 32 && id.chars().all(|digit| digit.is_ascii_hexdigit()), "{id}");
    let text = Path::new(env!("CARGO_MANIFEST_DIR")).join("Cargo.toml");
    assert_eq!(build_id(&text).expect_err("no id").kind(), ErrorKind::InvalidData);
}
