//! The files that a run reaches (`Folders`), and the errors of their calls.

use std::fs;
use std::io;
use std::os::unix::fs::symlink;
use std::path::{Path, PathBuf};

use aula_runtime::{Files, Folders, Kind, error_text};

fn folders(root: &Path) -> Folders {
    Folders::open([root]).expect("the folder opens")
}

/// An empty folder of the test `name`, with the folders `in` and `out`.
fn folder(name: &str) -> PathBuf {
    let folder = Path::new(env!("CARGO_TARGET_TMPDIR")).join("folders").join(name);
    let _ = fs::remove_dir_all(&folder);
    for name in ["in", "out"] {
        fs::create_dir_all(folder.join(name)).expect("the folder is made");
    }
    folder.canonicalize().expect("the folder is there")
}

/// The code of the error of `result`, as Node has it.
fn code<T>(result: io::Result<T>) -> String {
    match result {
        Ok(_) => "no error".to_owned(),
        Err(error) => error_text(&error, "").split(':').next().unwrap_or_default().to_owned(),
    }
}

fn count(folder: &Path) -> usize {
    fs::read_dir(folder).expect("the folder reads").count()
}

#[test]
fn a_run_uses_the_files_of_its_folders() {
    let folder = folder("in-folders");
    let (one, two) = (folder.join("in"), folder.join("out"));
    for (target, link) in [("a/b", "link"), ("none", "dangling"), ("loop", "loop")] {
        symlink(target, one.join(link)).expect("the link is made");
    }
    let files = Folders::open([&one, &two]).expect("the folders open");
    files.make_folder(&one.join("a")).expect("a folder");
    files.make_folder(&one.join("a/b")).expect("a folder");
    files.write(&one.join("a/b/large"), &[7; 100_000]).expect("a file");
    files.write(&one.join("a/b/small"), &[1, 2]).expect("a file");
    assert_eq!(files.read(&one.join("link/large")).expect("a file").len(), 100_000);
    assert_eq!(files.read(&one.join("a/../link/small")).expect("a file"), [1, 2]);
    let list = |folder: &Path| {
        let mut entries = files.list(folder).expect("a folder");
        entries.sort_by(|a, b| a.0.cmp(&b.0));
        entries
    };
    let entry = |name: &str, kind| (name.to_owned(), kind);
    let links =
        [entry("dangling", Kind::Link), entry("link", Kind::Link), entry("loop", Kind::Link)];
    assert_eq!(list(&one), [&[entry("a", Kind::Folder)], &links[..]].concat());
    assert_eq!(list(&one.join("link")), [entry("large", Kind::File), entry("small", Kind::File)]);
    assert_eq!(files.stat(&one.join("a/b/small"), true).expect("a file"), (Kind::File, 2));
    assert_eq!(files.stat(&one.join("link"), true).expect("a folder").0, Kind::Folder);
    assert_eq!(files.stat(&one.join("link"), false).expect("a link").0, Kind::Link);
    assert_eq!(code(files.stat(&one.join("dangling"), true)), "ENOENT");
    files.rename(&one.join("a/b/small"), &two.join("moved")).expect("the file moves");
    assert_eq!(files.read(&two.join("moved")).expect("a file"), [1, 2]);
    files.remove_file(&one.join("link")).expect("the link goes");
    assert_eq!(files.stat(&one.join("a/b/large"), true).expect("a file").1, 100_000);
}

#[test]
fn an_error_of_a_file_has_the_code_of_node() {
    let folder = folder("errors");
    let root = folder.join("in");
    fs::create_dir_all(root.join("a/b")).expect("the folder is made");
    fs::write(root.join("f"), "x").expect("the file is made");
    symlink("loop", root.join("loop")).expect("the link is made");
    let files = folders(&root);
    let at = |path: &str| root.join(path);
    assert_eq!(code(files.read(&at("no"))), "ENOENT");
    assert_eq!(code(files.read(&at("a"))), "EISDIR");
    assert_eq!(code(files.read(&at("f/x"))), "ENOTDIR");
    assert_eq!(code(files.read(&at("loop"))), "ELOOP");
    assert_eq!(code(files.write(&at("no/x"), &[])), "ENOENT");
    assert_eq!(code(files.write(&at("a"), &[])), "EISDIR");
    assert_eq!(code(files.list(&at("no"))), "ENOENT");
    assert_eq!(code(files.list(&at("f"))), "ENOTDIR");
    assert_eq!(code(files.stat(&at("loop"), true)), "ELOOP");
    assert_eq!(code(files.make_folder(&at("f"))), "EEXIST");
    assert_eq!(code(files.make_folder(&at("f/x"))), "ENOTDIR");
    assert_eq!(code(files.rename(&at("no"), &at("y"))), "ENOENT");
    assert_eq!(code(files.rename(&at("a"), &at("a/b/c"))), "EINVAL");
    assert_eq!(code(files.rename(&at("f"), &at("a"))), "EISDIR");
    let error = files.read(&at("no")).expect_err("no file");
    assert_eq!(error_text(&error, "open 'no'"), "ENOENT: no such file or directory, open 'no'");
}

#[test]
fn a_run_reaches_no_file_outside_its_folders() {
    let folder = folder("outside");
    let (inside, outside) = (folder.join("in"), folder.join("out"));
    let (secret, own) = (outside.join("secret"), inside.join("own"));
    fs::write(&secret, "secret").expect("the file is made");
    fs::write(&own, "own").expect("the file is made");
    fs::create_dir(inside.join("sub")).expect("the folder is made");
    fs::create_dir(folder.join("in-too")).expect("the folder is made");
    fs::write(folder.join("in-too/secret"), "secret").expect("the file is made");
    for (target, link) in [
        (secret.as_path(), "absolute"),
        (Path::new("../out/secret"), "relative"),
        (Path::new("../out"), "folder"),
        (Path::new("../out/new"), "dangling"),
        (Path::new("sub/../../out/secret"), "through"),
    ] {
        symlink(target, inside.join(link)).expect("the link is made");
    }
    let files = folders(&inside);
    for path in [
        "/etc/passwd".to_owned(),
        "etc/passwd".to_owned(),
        "../out/secret".to_owned(),
        String::new(),
        secret.display().to_string(),
        format!("{}/../out/secret", inside.display()),
        format!("{}/./../out/secret", inside.display()),
        format!("{}-too/secret", inside.display()),
        format!("{}/absolute", inside.display()),
        format!("{}/relative", inside.display()),
        format!("{}/folder/secret", inside.display()),
        format!("{}/folder/../out/secret", inside.display()),
        format!("{}/dangling", inside.display()),
        format!("{}/through", inside.display()),
        format!("/proc/self/root{}", secret.display()),
    ] {
        let (at, made) = (Path::new(&path), PathBuf::from(format!("{path}/made")));
        let beside = PathBuf::from(format!("{path}/../secret"));
        for (what, code) in [
            ("read", code(files.read(at))),
            ("write", code(files.write(at, &[0]))),
            ("list", code(files.list(at))),
            ("make", code(files.make_folder(&made))),
            ("rename", code(files.rename(&own, &made))),
            ("stat", code(files.stat(at, true))),
            ("remove", code(files.remove_file(&beside))),
            ("remove a folder", code(files.remove_folder(&beside))),
        ] {
            assert_eq!(code, "EACCES", "{what} {path}");
        }
    }
    // A link itself is in the folder: to remove it does not touch its target.
    files.remove_file(&inside.join("folder")).expect("the link goes");
    files.remove_file(&inside.join("relative")).expect("the link goes");
    assert_eq!((count(&outside), count(&inside)), (1, 5));
    assert_eq!(fs::read(&secret).expect("the file is there"), b"secret");
    assert_eq!(fs::read(&own).expect("the file is there"), b"own");
}

#[test]
fn a_run_only_reads_a_folder_that_it_does_not_change() {
    let folder = folder("read");
    let (inside, outside) = (folder.join("in"), folder.join("out"));
    let (own, kept) = (inside.join("own"), outside.join("kept"));
    fs::write(&own, "own").expect("the file is made");
    fs::write(&kept, "kept").expect("the file is made");
    symlink("../out", inside.join("relative")).expect("the link is made");
    symlink(&outside, inside.join("absolute")).expect("the link is made");
    let files = folders(&inside).and_read(&outside).expect("the folder opens");
    assert_eq!(files.read(&kept).expect("a file"), b"kept");
    assert_eq!(files.stat(&kept, true).expect("a file"), (Kind::File, 4));
    assert_eq!(files.list(&outside).expect("a folder").len(), 1);
    let to = |path: &str| PathBuf::from(format!("{}/{path}", inside.display()));
    for (at, result) in [
        files.write(&kept, &[0]),
        files.write(&outside.join("new"), &[0]),
        files.make_folder(&outside.join("new")),
        files.remove_file(&kept),
        files.remove_folder(&outside),
        files.rename(&own, &outside.join("new")),
        files.rename(&own, &kept),
        files.rename(&kept, &to("new")),
        files.write(&to("relative/new"), &[0]),
        files.write(&to("absolute/new"), &[0]),
        files.write(&to("../out/new"), &[0]),
        files.make_folder(&to("relative/new")),
        files.remove_file(&to("relative/kept")),
        files.rename(&own, &to("relative/new")),
        files.rename(&to("absolute/kept"), &to("new")),
    ]
    .into_iter()
    .enumerate()
    {
        assert_eq!(code(result), "EACCES", "call {at}");
    }
    assert_eq!((count(&inside), count(&outside)), (3, 1));
    assert_eq!(fs::read(&kept).expect("the file is there"), b"kept");
    // A folder in the other one has two rules for one file.
    for (one, read) in [(&folder, &outside), (&outside, &folder), (&outside, &outside)] {
        let error = folders(one).and_read(read).expect_err("the folders share files");
        assert!(error.to_string().contains("the two folders must be separate"), "{error}");
    }
}
