//! A small repository, built by the real Cargo: this test fails when a new version of Cargo writes other fingerprints.

use std::fs::{self, File};
use std::os::unix::fs::symlink;
use std::path::{Path, PathBuf};
use std::process::Command;

use aula_old_build_files::delete_old_build_files;

/// Writes the package `name` at `folder`, with one function that calls `body`.
fn package(folder: &Path, name: &str, manifest: &str, body: &str) {
    fs::create_dir_all(folder.join("src")).unwrap();
    let head = format!("[package]\nname = \"{name}\"\nversion = \"1.0.0\"\nedition = \"2024\"\n");
    fs::write(folder.join("Cargo.toml"), format!("{head}{manifest}")).unwrap();
    fs::write(folder.join("src/lib.rs"), format!("pub fn number() -> u8 {{ {body} }}\n")).unwrap();
}

/// Builds the tests and checks the types of the repository: the names of the packages that Cargo compiled.
fn build(root: &Path) -> Vec<String> {
    let mut compiled = Vec::new();
    for command in [&["test", "--no-run"][..], &["check"], &["doc", "--no-deps"]] {
        let output = Command::new(env!("CARGO"))
            .args(command)
            .args(["--offline", "--color", "never"])
            .env_remove("CARGO_TARGET_DIR")
            .current_dir(root)
            .output()
            .unwrap();
        let text = String::from_utf8(output.stderr).unwrap();
        assert!(output.status.success(), "{text}");
        for line in text.lines() {
            let mut words = line.split_whitespace();
            if let (Some("Compiling" | "Checking" | "Documenting"), Some(name)) =
                (words.next(), words.next())
            {
                compiled.push(name.to_owned());
            }
        }
    }
    compiled
}

/// The folders of `target/debug/build/<package>/`.
fn count(root: &Path, package: &str) -> usize {
    fs::read_dir(root.join("target/debug/build").join(package)).unwrap().count()
}

#[test]
fn the_files_of_old_builds_go_and_nothing_compiles_again() {
    let folder = PathBuf::from(env!("CARGO_TARGET_TMPDIR")).join("old-build-files");
    let _ = fs::remove_dir_all(&folder);
    let root = folder.join("repository");
    let app = |version: &str| {
        let manifest =
            format!("[dependencies]\nused = {{ path = \"../{version}\" }}\n[workspace]\n");
        package(&root, "app", &manifest, "used::number()");
    };
    package(&folder.join("first"), "used", "", "1");
    package(&folder.join("second"), "used", "", "2");
    fs::create_dir_all(root.join("tests")).unwrap();
    fs::write(root.join("tests/number.rs"), "#[test]\nfn number() { app::number(); }\n").unwrap();

    app("first");
    build(&root);
    let (apps, used) = (count(&root, "app"), count(&root, "used"));
    // After the first build nothing is old.
    assert_eq!(delete_old_build_files(&root).unwrap(), Some(0));

    app("second");
    build(&root);
    let old = count(&root, "app") + count(&root, "used") - apps - used;
    assert!(old > 0);

    // A link in `target/` is not followed, and its folder stays.
    let other = folder.join("other/0123456789abcdef");
    fs::create_dir_all(&other).unwrap();
    symlink(folder.join("other"), root.join("target/debug/build/other")).unwrap();

    // Cargo holds this lock while it builds.
    let lock = File::open(root.join("target/debug/.cargo-lock")).unwrap();
    lock.lock_shared().unwrap();
    assert_eq!(delete_old_build_files(&root).unwrap(), None);
    drop(lock);

    assert!(delete_old_build_files(&root).unwrap().unwrap() >= old);
    assert_eq!((count(&root, "app"), count(&root, "used")), (apps, used));
    assert!(other.is_dir());
    assert_eq!(build(&root), Vec::<String>::new());
}
