//! A run with the check of its types: which code runs, and which files the check reads.

use std::collections::{BTreeMap, BTreeSet};
use std::fs::{self, Permissions};
use std::io::{self, Write};
use std::os::unix::fs::{PermissionsExt as _, symlink};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use crate::project::{THEME, aula_json};
use crate::seen::Seen;
use crate::support::TestHost;
use crate::{steps, stop, support};
use aula_runtime::command::CommandName;
use aula_runtime::{FileKind, Files, Folders, Kept, Program, ReadSeek, RunError, RunStop};
use cached_dag::Disk;

/// What a run gives: its result, and its stdout.
type Ran = (Result<i32, RunError>, String);

/// A folder of the tests with the project `files`, in its folder `videos`. The project has the video `v`, whose chapters are
/// `one.ts` and `two.ts`.
fn project(name: &str, files: &[(&str, &str)]) -> PathBuf {
    let folder = Path::new(env!("CARGO_TARGET_TMPDIR")).join("types").join(name);
    let _ = fs::remove_dir_all(&folder);
    fs::create_dir_all(folder.join("videos")).expect("the folder is made");
    let json = aula_json(&[("v", &["one.ts", "two.ts"])]);
    let chapters = [("one.ts", ""), ("two.ts", "")];
    for (file, text) in [("aula.json", &*json), THEME].iter().chain(&chapters).chain(files) {
        fs::write(folder.join("videos").join(file), text).expect("the file is written");
    }
    folder
}

/// The code on stdin of a drawing that uses the module `index.ts`.
const INDEX: &str = "import * as videos from \"./index.ts\";\nexport default videos;\n";

/// The error of a drawing whose code ran to its end.
const RAN: &str = "it ran";

/// Draws in the project `videos` of `folder` with the code `INDEX`, and with `body` as the code of the program. There,
/// `load()` loads the code on stdin. The output has the findings.
fn run(folder: &Path, body: &str, files: impl Files + 'static) -> Ran {
    let (host, output) = support::host(files);
    let made = run_on(host, folder, body, RunStop::default());
    (made, output.stdout.take() + &findings(&output.stderr.take()))
}

/// `severity code file:line` of each finding in the text `text`, and only the message of a finding with no file: that one is
/// here one time.
fn findings(text: &str) -> String {
    let (mut file, mut found) = ("", Vec::new());
    for line in text.lines() {
        // The lines of the progress are before it.
        let line = line.rsplit("\u{1b}[2K").next().unwrap_or_default();
        let Some(line) = line.strip_prefix("  ") else {
            file = line;
            let error = line.strip_prefix("error").and_then(|error| error.split_once(": "));
            if let Some((_, message)) = error {
                let message = message.trim_matches('"').to_owned();
                if !found.contains(&message) {
                    found.push(message);
                }
            }
            continue;
        };
        for severity in ["error", "warning"] {
            if let Some((at, finding)) = line.split_once(&format!(" {severity}[")) {
                let line = at.trim().split(':').next().unwrap_or_default();
                let code = finding.split(']').next().unwrap_or_default();
                found.push(format!("{severity} {code} {file}:{line}"));
            }
        }
    }
    if found.is_empty() { text.to_owned() } else { found.join(", ") }
}

/// As `run`, on `host` and until `stop`.
fn run_on(host: TestHost, folder: &Path, body: &str, stop: RunStop) -> Result<i32, RunError> {
    run_in(&support::new_kept(), host, folder, body, INDEX, stop)
}

/// As `run_on`, in a process that keeps `kept`, with `code` on stdin.
fn run_in(
    kept: &Arc<Kept>,
    mut host: TestHost,
    folder: &Path,
    body: &str,
    code: &str,
    stop: RunStop,
) -> Result<i32, RunError> {
    code.clone_into(&mut host.stdin);
    host.cwd = folder.join("videos").display().to_string();
    let main = format!(
        "export const provided = {{}};
        export async function drawing(input, host) {{
            const load = () => host.project.load(input.file);
            const failed = (error) => {{
                if (error.diagnostic == null) throw error;
                return error.diagnostic;
            }};
            const ran = {{ severity: 'error', message: 'it ran', stack: [], related: [] }};
            const diagnostics = [await (async () => {{ {body}; return ran; }})().catch(failed)];
            return {{ value: {{ diagnostics, pictures: [] }} }};
        }}"
    );
    let modules = BTreeMap::from([("main.js".to_owned(), main.into())]);
    let kept = Arc::clone(kept);
    let command = aula_runtime::command::Command {
        positional: vec!["a.png".to_owned()],
        ..aula_runtime::command::Command::new(CommandName::Draw)
    };
    Program { stop, kept, ..support::program(&modules) }.run(&command, host)
}

/// Checks the chapters `given` of the video `v` in the project of `host`, or all of them. The step of each chapter loads its
/// module.
fn check(mut host: TestHost, folder: &Path, given: &[&str]) -> Result<i32, RunError> {
    host.cwd = folder.display().to_string();
    let modules = steps::modules(
        "export const serve = (declared, host) => {
            const { localId, chapters } = declared.videos.find(({ localId }) => localId === 'v');
            const list = () => right([{ _tag: 'Right', right: { localId, narrator: 'aula/george' } }]);
            const task = async (_, chapter) => {
                if (chapter > 0) await host.project.load(chapters[chapter - 1]);
                return { value: 'it ran' };
            };
            return steps([], task, { list }, chapters.length + 1);
        };",
    );
    let command = aula_runtime::command::Command {
        video: Some("v".to_owned()),
        positional: given.iter().map(|one| (*one).to_owned()).collect(),
        ..aula_runtime::command::Command::new(CommandName::Check)
    };
    support::program(&modules).run(&command, host)
}

const WRONG: &[(&str, &str)] = &[("index.ts", "\nexport const side: number = \"a\";\n")];

#[test]
fn the_code_of_a_drawing_runs_and_an_error_of_its_types_is_a_warning() {
    let body = "await load()";
    let good = project("good", &[("index.ts", "export const side: number = 1;\n")]);
    assert_eq!(run(&good, body, Disk::default()), (Ok(1), RAN.to_owned()));
    let wrong = run(&project("wrong", WRONG), body, Disk::default());
    assert_eq!(wrong, (Ok(1), "warning TS2322 index.ts:2, it ran".to_owned()));
}

#[test]
fn a_check_has_the_types_of_the_chapters_of_the_command() {
    let checked = |name: &str, files: &[(&str, &str)], given: &[&str]| {
        let folder = project(name, files).join("videos");
        let (host, output) = support::host(Disk::default());
        assert_eq!(check(host, &folder, given), Ok(1));
        findings(&output.stdout.take())
    };
    let two = ("two.ts", "import { side } from \"./kit.ts\";\nexport default side;\n");
    let kit = ("kit.ts", "export const side: string = 1;\n");
    let files = [("one.ts", "export default 1;\n"), two, kit];
    assert_eq!(checked("one-chapter", &files, &["1"]), "it ran");
    assert_eq!(checked("other-chapter", &files, &["2"]), "error TS2322 kit.ts:1, it ran");
    assert_eq!(checked("no-chapter", &files, &[]), "error TS2322 kit.ts:1, it ran");
    // Each error is there one time, also when each chapter imports the file.
    let both = [("one.ts", two.1), two, kit];
    assert_eq!(checked("one-time", &both, &[]), "error TS2322 kit.ts:1, it ran");
    // The errors of all the chapters show together.
    let wrong = "export const text: string = 1;\nexport default 1;\n";
    let found = checked("together", &[("one.ts", wrong), ("two.ts", wrong)], &[]);
    assert_eq!(found, "error TS2322 one.ts:1, error TS2322 two.ts:1, it ran");
}

#[test]
fn the_check_gets_no_file_out_of_the_folder() {
    // V8 does not see an import of a type.
    let index = "import type { Side } from \"../outside.ts\";
import type { Link } from \"./link.ts\";
export const side: Side = 1;
export const link: Link = 1;
";
    let folder = project("outside", &[("index.ts", index)]);
    let outside = "export type Side = string;\nexport type Link = string;\n";
    fs::write(folder.join("outside.ts"), outside).expect("the file is written");
    std::os::unix::fs::symlink(folder.join("outside.ts"), folder.join("videos/link.ts"))
        .expect("the link is made");
    // With the text of the file, `side` and `link` have errors.
    let ran = run(&folder, "await load()", Disk::default());
    assert_eq!(
        ran,
        (
            Ok(1),
            "warning import-outside index.ts:1, warning import-outside index.ts:2, it ran"
                .to_owned()
        )
    );
    // The files of a build on a server have no link that leaves the folder.
    let files = Folders::open([folder.join("videos")]).expect("the folder opens");
    let ran = run(&folder, "await load()", files);
    assert_eq!(
        ran,
        (
            Ok(1),
            "warning import-outside index.ts:1, warning import-missing index.ts:2, it ran"
                .to_owned()
        )
    );
}

#[test]
fn the_check_finds_the_file_that_the_program_loads() {
    let number = "export const side: number = 1;\n";
    let text = "export const side: string = \"a\";\n";
    let kits = [
        // The conditions in the order of the package.
        ("a", r#"{ "exports": { "import": "./number.ts", "default": "./text.ts" } }"#),
        ("b", r#"{ "exports": { "default": "./number.ts", "import": "./text.ts" } }"#),
        ("c", r#"{ "main": "./number.ts", "module": "./text.ts" }"#),
        // The types are only for the check.
        ("d", r#"{ "exports": { "types": "./number.d.ts", "default": "./text.js" } }"#),
        ("e", r#"{ "main": "./number.js" }"#),
    ];
    let index: String = kits
        .iter()
        .map(|(name, _)| {
            format!("import {{ side as {name} }} from \"{name}\";\nexport const of_{name}: number = {name};\n")
        })
        .collect();
    let folder = project("same-file", &[("index.ts", &index)]);
    let write = |name: &str, file: &str, text: &str| {
        let folder = folder.join("videos/node_modules").join(name);
        fs::create_dir_all(&folder).expect("the folder is made");
        fs::write(folder.join(file), text).expect("the file is written");
    };
    for (name, manifest) in kits {
        write(name, "package.json", manifest);
        for (file, text) in [
            ("number.ts", number),
            ("text.ts", text),
            ("number.js", "export const side = 1;\n"),
            ("text.js", "export const side = \"a\";\n"),
            ("number.d.ts", "export declare const side: number;\n"),
            ("text.d.ts", "export declare const side: string;\n"),
        ] {
            // The two kinds are not in one package: TypeScript reads `a.ts` for `a.js`.
            if file.ends_with(".js") == manifest.contains(".js")
                || (file.ends_with(".d.ts") && manifest.contains(".js"))
            {
                write(name, file, text);
            }
        }
    }
    let ran = run(&folder, "await load()", Disk::default());
    assert_eq!(ran, (Ok(1), RAN.to_owned()));
}

#[test]
fn an_import_with_an_error_does_not_hide_one_of_another_file() {
    let index = "import { a } from \"./a.ts\";\nimport type { b } from \"./b.ts\";\nexport const both: (string | typeof b)[] = [a];\n";
    let a = "import data from \"./data.json\" with { type: \"json\" };\nexport const a: string = data.side;\n";
    let b = "import data from \"./data.json\";\nexport const b = data;\n";
    let data = "{ \"side\": 1 }";
    let files = [("index.ts", index), ("a.ts", a), ("b.ts", b), ("data.json", data)];
    let ran = run(&project("same-import", &files), "await load()", Disk::default());
    assert_eq!(
        ran,
        (Ok(1), "warning TS2322 a.ts:2, warning import-form b.ts:1, it ran".to_owned())
    );
}

#[test]
fn each_way_to_import_a_type_checks_its_file() {
    let side = "export type Side = number;\nexport const text: string = 1;\n";
    for index in [
        "import type { Side } from \"./side.ts\";\nexport const side: Side = 1;\n",
        "export const side: import(\"./side.ts\").Side = 1;\n",
    ] {
        let folder = project("import-type", &[("index.ts", index), ("side.ts", side)]);
        let ran = run(&folder, "await load()", Disk::default());
        assert_eq!(ran, (Ok(1), "warning TS2322 side.ts:2, it ran".to_owned()));
    }
}

/// Imports that do not load a file when the code runs, one in each line of a module: the import, and the whole text of
/// its warning, or `""`. The one warning is that of aula, and not one of
/// TypeScript. A fix prints only with the first error that has it.
const NOT_RUN: &[(&str, &str)] = &[
    ("import type { A1 } from \"./a.ts\"", ""),
    ("import type { A2 } from \"./types.d.ts\"", ""),
    ("import type A3 from \"./data.json\"", ""),
    ("export type A4 = import(\"./a.ts\").A1", ""),
    (
        "import type { E1 } from \"./a.js\"",
        "import-missing: no file \"./a.js\" (looked for a.js). write \"./a.ts\"",
    ),
    (
        "import type { E2 } from \"./types\"",
        "import-missing: no file \"./types\" (looked for types). write \"./types.d.ts\"",
    ),
    (
        "import type { E3 } from \"./folder\"",
        "import-missing: \"./folder\" is a folder, and an import names a file. write \"./folder/index.ts\"",
    ),
    (
        "export type E4 = import(\"folder/index.ts\").E3",
        "import-missing: \"folder/index.ts\" is the name of a package, and not the path of a file",
    ),
    (
        "import type { E5 } from \"node:fs\"",
        "module-error: \"node:fs\" is a module of Node, and a video has no Node. remove the import. For data, import a file of the project",
    ),
    (
        "import unused from \"gone\"",
        "module-error: the package \"gone\" is not in node_modules. install the package, or correct its name. The path of a file starts with \"./\"",
    ),
    (
        "import type { E6 } from \"old\"",
        "module-error: the package \"old\" is CommonJS: aula loads only ES modules. It is not made for aula: write the code that you need in the project",
    ),
    (
        "import type { E7 } from \"kit/inner.js\"",
        "module-error: the package \"kit\" does not give \"kit/inner.js\". import a name that it gives: \"kit/old.js\". RULES",
    ),
    (
        "import data from \"./data.json\"",
        "import-form: \"./data.json\" is a JSON file: its import needs the type. write `import data from \"./data.json\" with { type: \"json\" }`",
    ),
    (
        "import type E8 from \"./data.json\" with { type: \"json\" }",
        "import-form: an import of a type takes no `with`. remove it: write `import type E8 from \"./data.json\"`",
    ),
    (
        "import old from \"./data.json\" assert { type: \"json\" }",
        "import-form: `assert` is the old form of `with`. write `import old from \"./data.json\" with { type: \"json\" }`",
    ),
    (
        "import type { E9 } from \"kit/old.js\"",
        "module-error: the package \"kit\" is CommonJS: aula loads only ES modules",
    ),
    (
        "import clip from \"./clip.mp4\" with { type: \"json\" }",
        "import-form: \"./clip.mp4\" is a clip: its import takes no `with`. remove it: write `import clip from \"./clip.mp4\"`",
    ),
    (
        "import type E10 from \"./style.css\"",
        "import-kind: \"./style.css\" is a .css file: aula does not load this type. aula loads modules (.ts, .mts, .js, .mjs), data (.json) and files with one of these extensions: mp4, webm, wav, mp3, png, jpg, jpeg, webp, gif, svg, ttf, otf",
    ),
];

#[test]
fn an_import_that_does_not_run_has_the_warning_of_aula_and_no_other() {
    let index: String = NOT_RUN.iter().map(|(import, _)| format!("{import};\n")).collect();
    let index = format!("{index}export const right: typeof A3 = {{ side: 1 }};\n");
    let a = "export type A1 = 1;\nexport default 1;\n";
    let files = [("index.ts", &*index), ("a.ts", a), ("clip.mp4", ""), ("style.css", "")];
    let folder = project("not-run", &files);
    let write = |file: &str, text: &str| {
        let path = folder.join("videos").join(file);
        fs::create_dir_all(path.parent().expect("a folder")).expect("the folder is made");
        fs::write(path, text).expect("the file is written");
    };
    write("types.d.ts", "export type A2 = 1;\n");
    write("data.json", "{ \"side\": 1 }");
    write("folder/index.ts", "export type E3 = 1;\n");
    write("node_modules/kit/package.json", r#"{ "exports": { "./old.js": "./old.js" } }"#);
    write("node_modules/kit/inner.js", "export {};\n");
    write("node_modules/kit/old.js", "exports.a = 1;\n");
    write("node_modules/old/package.json", r#"{ "main": "./a.js", "types": "./a.d.ts" }"#);
    write("node_modules/old/a.js", "exports.a = 1;\n");
    write("node_modules/old/a.d.ts", "export type E6 = 1;\n");
    let (host, output) = support::host(Disk::default());
    let ran = run_on(host, &folder, "await load()", RunStop::default());
    assert_eq!(ran, Ok(1));
    // Each one is `  line:column warning[code]: message`, and its fix is in the next line.
    let messages = output.stderr.take();
    let mut found = vec![String::new(); NOT_RUN.len()];
    for line in messages.lines().filter(|line| line.starts_with("  ")) {
        let line = line.trim_start();
        if let Some(fix) = line.strip_prefix("fix: ") {
            found
                .iter_mut()
                .rfind(|one| !one.is_empty())
                .expect("an error")
                .push_str(&format!(". {fix}"));
            continue;
        }
        let (at, error) = line.split_once(" warning[").unwrap_or_else(|| panic!("{messages}"));
        let at: usize = at.split(':').next().and_then(|at| at.parse().ok()).expect("a line");
        assert_eq!(found[at - 1], "", "one warning in each line: {messages}");
        found[at - 1] = error.replacen("]: ", ": ", 1);
    }
    let rules = "aula finds the files of packages with oxc_resolver (https://github.com/oxc-project/oxc-resolver), by the rules of Node for ES modules";
    for ((import, expected), found) in NOT_RUN.iter().zip(&found) {
        assert_eq!(*found, expected.replace("RULES", rules), "{import}");
    }
}

/// A `tsc` that gives no answer.
fn silent(folder: &Path) -> PathBuf {
    // This process never has it open to write: a process that starts then would make it busy.
    let (script, late) = (folder.join("script"), folder.join("tsc"));
    fs::write(&script, "#!/bin/sh\nexec sleep 300\n").expect("the script is written");
    fs::set_permissions(&script, Permissions::from_mode(0o755)).expect("the script can start");
    let copied = Command::new("cp").args([&script, &late]).status().expect("cp starts");
    assert!(copied.success());
    late
}

#[test]
fn a_stop_ends_a_run_that_waits_for_its_types() {
    let folder = project("late", WRONG);
    let (mut host, _) = support::host(Disk::default());
    host.tsc = silent(&folder);
    let start = Instant::now();
    let stop = stop::stop_after(Duration::from_millis(500));
    let ran = run_on(host, &folder, "await load()", stop);
    assert_eq!(ran, Err(RunError::Stopped));
    assert!(start.elapsed() < Duration::from_secs(10), "the run ended");
}

#[test]
fn the_code_does_not_wait_for_the_types() {
    let read = Arc::default();
    let json = aula_json::<&str>(&[("v", &[])]);
    let files =
        [("aula.json", &*json), THEME, ("index.ts", "export default 1;"), ("after.txt", "")];
    let files = files.map(|(name, text)| (Path::new(PROJECT).join(name), text.to_owned())).into();
    let folders = [PROJECT.into(), "/project".into()].into();
    let memory = Memory { files, folders, read: Arc::clone(&read) };
    let (mut host, output) = support::host(memory);
    host.tsc = silent(&project("no-answer", &[]));
    let body = format!(
        "await load();
        try {{ host.wasm('file://{PROJECT}/after.txt') }} catch {{}}
        console.log('yes')"
    );
    let stop = stop::stop_after(Duration::from_millis(500));
    let ran = run_on(host, Path::new("/project"), &body, stop);
    assert_eq!((ran, &**output.stdout.borrow()), (Err(RunError::Stopped), "yes\n"));
    assert!(read.lock().expect("no panic").contains("after.txt"), "the code ran");
}

#[test]
fn the_text_of_the_code_comes_with_the_errors_of_the_types() {
    let one = "declare const console: { log(text: string): void };
import \"./used.ts\";\nconsole.log(\"one\");\n";
    let wrong = "export const side: number = \"a\";\n";
    let folder = project("text", &[("one.ts", one), ("used.ts", wrong), ("two.ts", wrong)]);
    let (host, output) = support::host(Disk::default());
    assert_eq!(check(host, &folder.join("videos"), &["1"]), Ok(1));
    let text = output.stdout.take();
    assert!(text.starts_with("one\n"), "{text}");
    assert_eq!(findings(&text), "error TS2322 used.ts:1, it ran");
}

#[test]
fn the_warnings_of_the_types_are_there_when_a_limit_ends_the_code() {
    let index = "declare const console: { log(text: string): void };
export const side: number = \"a\";\nconsole.log(\"a\".repeat(2 ** 24 + 1));\n";
    let ran = run(&project("limit", &[("index.ts", index)]), "await load()", Disk::default());
    assert_eq!(ran, (Err(RunError::Printed(16_000_000)), "warning TS2322 index.ts:2".to_owned()));
}

const TWICE: &str = "import { side } from \"./kit.ts\";
export const twice: number = side * 2;
export { default as one } from \"./one.ts\";
";
const GOOD: [(&str, &str); 3] = [
    ("index.ts", TWICE),
    ("kit.ts", "export const side = 1;\n"),
    ("one.ts", "export default 1;\n"),
];
const WRONG_KIT: &str = "export const side = \"a\";\n";
const IN_INDEX: &str = "warning TS2362 index.ts:2, it ran";

/// The files of a project, in memory, and those that a run read. It has no link. A run reads each file of code one time, so
/// the code that runs is the code that the check gets.
struct Memory {
    files: BTreeMap<PathBuf, String>,
    folders: BTreeSet<PathBuf>,
    read: Arc<Mutex<BTreeSet<String>>>,
}

fn unused<T>() -> io::Result<T> {
    Err(io::ErrorKind::Unsupported.into())
}

impl Files for Memory {
    fn read(&self, path: &Path) -> io::Result<Vec<u8>> {
        let text = self.files.get(path).ok_or(io::ErrorKind::NotFound)?;
        let name = path.strip_prefix(PROJECT).expect("a file of the project").to_string_lossy();
        let first = self.read.lock().expect("no panic").insert(name.to_string());
        assert!(first || name == "aula.json", "a second read of {name}");
        Ok(text.clone().into_bytes())
    }
    fn list(&self, _: &Path) -> io::Result<Vec<(String, FileKind)>> {
        unused()
    }
    fn stat(&self, path: &Path, _: bool) -> io::Result<(FileKind, u64)> {
        match self.files.get(path) {
            Some(text) => Ok((FileKind::File, text.len() as u64)),
            None if self.folders.contains(path) => Ok((FileKind::Folder, 0)),
            None => Err(io::ErrorKind::NotFound.into()),
        }
    }
    fn real(&self, path: &Path) -> io::Result<PathBuf> {
        Ok(path.to_owned())
    }
    fn open(&self, _: &Path) -> io::Result<Box<dyn ReadSeek>> {
        unused()
    }
    fn create(&self, _: &Path) -> io::Result<Box<dyn Write>> {
        unused()
    }
    fn lock(&self, _: &Path) -> io::Result<Option<fs::File>> {
        unused()
    }
    fn make_folder(&self, _: &Path) -> io::Result<()> {
        unused()
    }
    fn remove_file(&self, _: &Path) -> io::Result<()> {
        unused()
    }
    fn remove_folder(&self, _: &Path) -> io::Result<()> {
        unused()
    }
    fn mark_used(&self, _: &Path) -> io::Result<()> {
        unused()
    }
    fn rename(&self, _: &Path, _: &Path) -> io::Result<()> {
        unused()
    }
}

const PROJECT: &str = "/project/videos";

#[test]
fn a_check_of_one_chapter_reads_no_other_chapter_of_a_large_project() {
    const VIDEOS: usize = 1000;
    let mut files = BTreeMap::new();
    let folders: Vec<String> = (0..VIDEOS).map(|at| format!("v{at}")).collect();
    let mut chapters = Vec::new();
    for folder in &folders {
        files.insert(format!("{folder}/side.ts"), "export type Side = number;\n".to_owned());
        let own: [String; 9] = std::array::from_fn(|at| format!("{folder}/{at}.ts"));
        let text = "import { one } from \"../kit.ts\";\nimport type { Side } from \"./side.ts\";\nexport default one as Side;\n";
        files.extend(own.iter().map(|file| (file.clone(), text.to_owned())));
        chapters.push(own);
    }
    // The video of the command has the localId `v`.
    let ids = folders.iter().map(|id| if id == "v7" { "v" } else { id });
    let videos: Vec<_> = ids.zip(&chapters).map(|(id, chapters)| (id, &chapters[..])).collect();
    files.insert("aula.json".to_owned(), aula_json(&videos));
    files.insert(THEME.0.to_owned(), THEME.1.to_owned());
    files.insert("kit.ts".to_owned(), "export const one = 1;\n".to_owned());
    // An error in another video, and in another chapter of the video: no one asked for it.
    let wrong = "export const video: string = 1;\n";
    files.insert("v8/0.ts".to_owned(), wrong.to_owned());
    files.insert("v7/3.ts".to_owned(), wrong.to_owned());
    assert!(files.len() > 10_000);
    let checked = |given: &[&str]| {
        let read = Arc::default();
        let files = files.iter().map(|(name, text)| (Path::new(PROJECT).join(name), text.clone()));
        let folders = folders.iter().map(|folder| Path::new(PROJECT).join(folder));
        let folders = folders.chain([PROJECT.into(), "/project".into()]).collect();
        let memory = Memory { files: files.collect(), folders, read: Arc::clone(&read) };
        let (host, output) = support::host(memory);
        assert_eq!(check(host, Path::new(PROJECT), given), Ok(1));
        let read = std::mem::take(&mut *read.lock().expect("no panic"));
        (findings(&output.stdout.take()), read)
    };
    let (found, read) = checked(&["2"]);
    assert_eq!(found, "it ran");
    let expected = ["aula.json", "theme.ts", "kit.ts", "v7/1.ts", "v7/side.ts"];
    assert_eq!(read, expected.map(str::to_owned).into());
    let (found, _) = checked(&["4"]);
    assert_eq!(found, "error TS2322 v7/3.ts:1, it ran");
}

/// What a run of `Again` prints when the types are correct.
const LOADED: &str = RAN;

/// A project that is checked again and again, in one process.
struct Again {
    folder: PathBuf,
    kept: Arc<Kept>,
}

impl Again {
    fn new(name: &str) -> Self {
        Self { folder: project(name, &GOOD), kept: support::new_kept() }
    }

    fn at(&self, file: &str) -> PathBuf {
        self.folder.join("videos").join(file)
    }

    fn write(&self, file: &str, text: &str) {
        fs::create_dir_all(self.at(file).parent().expect("a folder")).expect("the folder is made");
        fs::write(self.at(file), text).expect("the file is written");
    }

    fn check(&self, kept: &Arc<Kept>, drawing: Option<&str>, stop: RunStop) -> Ran {
        let (host, output) = support::host(Disk::default());
        let body = "await load()";
        let ran = run_in(kept, host, &self.folder, body, drawing.unwrap_or(INDEX), stop);
        (ran, output.stdout.take() + &findings(&output.stderr.take()))
    }

    /// What a run prints: its findings, and that the chapter loaded. A new process must print the same.
    fn prints(&self, drawing: Option<&str>) -> String {
        let ran = self.check(&self.kept, drawing, RunStop::default());
        let new = self.check(&support::new_kept(), drawing, RunStop::default());
        assert_eq!(ran, new);
        ran.1
    }

    /// Each process of `tsc` of the project: its command line has the folder, which only this test uses.
    fn open(&self) -> Vec<String> {
        let folder = self.folder.to_str().expect("a path in UTF-8");
        let found = Command::new("pgrep").args(["-f", folder]).output().expect("pgrep starts");
        let found = String::from_utf8(found.stdout).expect("numbers");
        found.lines().map(str::to_owned).collect()
    }

    /// Runs one time, and gives the process of `tsc` that stays open.
    fn tsc(&self) -> String {
        let ran = self.check(&self.kept, None, RunStop::default());
        assert_eq!(ran, (Ok(1), LOADED.to_owned()));
        let open = self.open();
        assert_eq!(open.len(), 1, "one tsc is open");
        open[0].clone()
    }
}

fn signal(signal: &str, process: &str) {
    let sent = Command::new("kill").args([signal, process]).status().expect("kill starts");
    assert!(sent.success());
}

#[test]
fn a_run_sees_each_change_in_the_tsc_that_is_open() {
    let project = Again::new("again");
    let tsc = project.tsc();
    // The file with the error is not the one that changed.
    project.write("kit.ts", WRONG_KIT);
    assert_eq!(project.prints(None), IN_INDEX);
    fs::remove_file(project.at("kit.ts")).expect("the file goes");
    assert_eq!(project.prints(None), "error import-missing index.ts:1");
    project.write("kit.ts", GOOD[1].1);
    assert_eq!(project.prints(None), LOADED);
    // A chapter gets a new file, with an error.
    project.write("one.ts", "import { more } from \"./more.ts\";\nexport default more;\n");
    project.write("more.ts", "export const more: number = \"a\";\n");
    assert_eq!(project.prints(None), "warning TS2322 more.ts:1, it ran");
    project.write("one.ts", GOOD[2].1);

    // A package is a link: to another package, and with other files.
    project.write("index.ts", &TWICE.replace("./kit.ts", "kit"));
    for (name, side) in [("numbers", "number"), ("texts", "string")] {
        let folder = format!("node_modules/{name}");
        project.write(
            &format!("{folder}/package.json"),
            "{ \"main\": \"./a.js\", \"types\": \"./a.d.ts\" }",
        );
        project.write(&format!("{folder}/a.js"), "export const side = 1;\n");
        project
            .write(&format!("{folder}/a.d.ts"), &format!("export declare const side: {side};\n"));
        project.write(&format!("{folder}/b.d.ts"), "export declare const side: string;\n");
    }
    assert_eq!(project.prints(None), "error module-error index.ts:1");
    let link = project.at("node_modules/kit");
    symlink("numbers", &link).expect("the link is made");
    assert_eq!(project.prints(None), LOADED);
    fs::remove_file(&link).expect("the link goes");
    symlink("texts", &link).expect("the link is made");
    assert_eq!(project.prints(None), IN_INDEX);
    project.write("node_modules/texts/a.d.ts", "export declare const side: number;\n");
    assert_eq!(project.prints(None), LOADED);
    project.write(
        "node_modules/texts/package.json",
        "{ \"main\": \"./a.js\", \"types\": \"./b.d.ts\" }",
    );
    assert_eq!(project.prints(None), IN_INDEX);
    project.write("index.ts", TWICE);

    // The code of `aula draw` is no file.
    let drawing = "import { side } from \"./kit.ts\";\nexport const twice: number = side * 2;\n";
    assert_eq!(project.prints(Some(drawing)), LOADED);
    let wrong = drawing.replace("number", "string");
    assert_eq!(project.prints(Some(&wrong)), "warning TS2322 <stdin>.ts:2, it ran");
    assert_eq!(project.prints(Some(drawing)), LOADED);
    assert!(project.open().contains(&tsc), "it is the same tsc");
}

#[test]
fn the_runs_at_the_same_time_use_one_tsc() {
    let project = Again::new("one-tsc");
    let tsc = project.tsc();
    for _ in 0..3 {
        thread::scope(|scope| {
            for at in 0..4 {
                let project = &project;
                // Each one draws another code: an odd one has an error.
                let kind = if at % 2 == 0 { "number" } else { "string" };
                let expected = if at % 2 == 0 { LOADED } else { "warning TS2322" };
                scope.spawn(move || {
                    let drawing =
                        format!("export const twice{at}: {kind} = {at};\nexport default 1;\n");
                    let ran = project.check(&project.kept, Some(&drawing), RunStop::default());
                    assert!(ran.0 == Ok(1) && ran.1.contains(expected), "{ran:?}");
                });
            }
        });
        assert_eq!(project.open(), [tsc.as_str()]);
    }
}

#[test]
fn a_tsc_that_was_killed_is_the_error_of_one_run() {
    let project = Again::new("killed");
    let tsc = project.tsc();
    signal("-9", &tsc);
    let start = Instant::now();
    let (ran, messages) = project.check(&project.kept, None, RunStop::default());
    assert_eq!(ran, Ok(1));
    assert!(messages.contains("the check of the types failed"), "{messages}");
    assert_ne!(project.tsc(), tsc);
    assert!(start.elapsed() < Duration::from_secs(5), "no run waited");
}

#[test]
fn a_stop_ends_a_tsc_that_does_not_answer() {
    let project = Again::new("frozen");
    let tsc = project.tsc();
    signal("-STOP", &tsc);
    let start = Instant::now();
    let stop = stop::stop_after(Duration::from_millis(300));
    assert_eq!(project.check(&project.kept, None, stop).0, Err(RunError::Stopped));
    assert_ne!(project.tsc(), tsc);
    assert!(start.elapsed() < Duration::from_secs(5), "no run waited");
}

#[test]
fn the_time_without_use_of_a_tsc_starts_at_the_end_of_the_run() {
    let project = Again::new("long-run");
    let unused = Duration::from_secs(1);
    // The run waits for a slow file after the check of its types.
    let read = |path: &Path| {
        if path == Path::new("/slow") {
            thread::sleep(Duration::from_millis(1200));
        }
    };
    let (host, output) = support::host(Seen { files: Disk::default(), read });
    let body = "await load(); try { host.wasm('file:///slow') } catch {}";
    let start = Instant::now();
    let ran = run_in(&project.kept, host, &project.folder, body, INDEX, RunStop::default());
    assert_eq!((ran, findings(&output.stderr.take())), (Ok(1), LOADED.to_owned()));
    assert!(start.elapsed() > unused, "the run is long");
    project.kept.end_unused(unused);
    assert_eq!(project.open().len(), 1, "the run just ended");
    thread::sleep(unused);
    project.kept.end_unused(unused);
    assert_eq!(project.open().len(), 0, "no run used it for the time");
}
