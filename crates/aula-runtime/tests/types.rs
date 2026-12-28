//! A run with the check of its types: which code runs, and which files the check reads.

use std::collections::{BTreeMap, BTreeSet};
use std::fs::{self, Permissions};
use std::io::{self, Read, Write};
use std::os::unix::fs::{PermissionsExt as _, symlink};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use crate::support::TestHost;
use crate::{steps, stop, support};
use aula_command::CommandName;
use aula_runtime::{Disk, Files, Folders, Kept, Kind, Program, RunError, RunStop};

/// What a run gives: its result, and its stdout.
type Ran = (Result<i32, RunError>, String);

/// The files that each project of these tests has, with `theme.ts` (`theme`). The entry has no default export of its own.
const BASE: [(&str, &str); 2] = [
    ("aula.json", r#"{ "entry": "./entry.ts", "theme": "./theme.ts", "language": "en" }"#),
    ("entry.ts", "import * as videos from \"./index.ts\";\nexport default videos;\n"),
];

/// The text of `theme.ts`: a function that loads the lazy part of `parts` that a test names.
fn theme(parts: &[&str]) -> String {
    let parts: String = parts
        .iter()
        .map(|name| format!("  \"{name}\": () => import(\"./{name}.ts\"),\n"))
        .collect();
    format!(
        "const parts: Record<string, () => Promise<unknown>> = {{\n{parts}}};\nexport default (name: string) => parts[name]();\n"
    )
}

/// A folder of the tests with the project `files`, in its folder `videos`.
fn project(name: &str, files: &[(&str, &str)]) -> PathBuf {
    let folder = Path::new(env!("CARGO_TARGET_TMPDIR")).join("types").join(name);
    let _ = fs::remove_dir_all(&folder);
    fs::create_dir_all(folder.join("videos")).expect("the folder is made");
    for (file, text) in BASE.iter().chain(files) {
        fs::write(folder.join("videos").join(file), text).expect("the file is written");
    }
    let parts: Vec<_> = ["one", "two"]
        .into_iter()
        .filter(|name| files.iter().any(|(file, _)| *file == format!("{name}.ts")))
        .collect();
    fs::write(folder.join("videos/theme.ts"), theme(&parts)).expect("the file is written");
    folder
}

/// The code on stdin of a drawing that uses the module `index.ts`.
const INDEX: &str = "import * as videos from \"./index.ts\";\nexport default videos;\n";

/// The error of a drawing whose code ran to its end.
const RAN: &str = "error: it ran\n";

/// Draws in the project `videos` of `folder` with the code `INDEX`, and with `body` as the code of the program. There,
/// `entry()` loads the entry, and `load` loads a lazy part and writes its name. The output has the errors.
fn run(folder: &Path, body: &str, files: impl Files + 'static) -> Ran {
    let (host, output) = support::host(files);
    let made = run_on(host, folder, body, RunStop::default());
    (made, output.stdout.take() + &errors(&output.stderr.take()))
}

/// `code file:line` of each error in the messages `text`. The message of an error with no code stays.
fn errors(text: &str) -> String {
    let (mut file, mut found) = ("", Vec::new());
    for line in text.lines() {
        // The lines of the progress are before it.
        let line = line.rsplit("\u{1b}[2K").next().unwrap_or_default();
        let Some(line) = line.strip_prefix("  ") else {
            file = line;
            continue;
        };
        if let Some((at, error)) = line.split_once(" error[") {
            let line = at.trim().split(':').next().unwrap_or_default();
            let code = error.split(']').next().unwrap_or_default();
            found.push(format!("{code} {file}:{line}"));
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
            const entry = async () => {{
                const loaded = await host.project.load();
                await loaded.default();
                return loaded;
            }};
            const load = async (name) => {{
                await (await entry()).__aulaTheme(name);
                console.log(name);
            }};
            const failed = (error) => {{
                if (error.diagnostic == null) throw error;
                return error.diagnostic;
            }};
            const ran = {{ severity: 'error', message: 'it ran', stack: [], related: [] }};
            return {{ left: [await (async () => {{ {body}; return ran; }})().catch(failed)] }};
        }}"
    );
    let modules = BTreeMap::from([("main.js".to_owned(), main.into())]);
    let kept = Arc::clone(kept);
    let command = aula_command::Command {
        positional: vec!["a.png".to_owned()],
        ..aula_command::Command::new(CommandName::Draw)
    };
    Program { stop, kept, ..support::program(&modules) }.run(&command, host)
}

/// Checks the video `v`, whose module is `used`, in the project of `host`. The project has the videos `unused` too. `task`
/// is the code of the step of its chapter in another isolate, with `load`.
fn check(
    mut host: TestHost,
    folder: &Path,
    used: &str,
    unused: &[String],
    task: &str,
) -> Result<i32, RunError> {
    host.cwd = folder.display().to_string();
    let unused = serde_json::to_string(unused).expect("JSON");
    let modules = steps::modules(&format!(
        "const at = (id, file) => ({{ id, linkId: null, playlist: 'all', place: {{ file, line: 1, col: 1 }}, module: file, entryTheme: false, chapters: 1, narrator: 'aula/george' }});
        const videos = [at('v', '{used}'), ...{unused}.map((file, i) => at(`other-${{i}}`, file))];
        export const serve = async (declared, host) => {{
            const {{ __aulaTheme }} = await host.project.load();
            const load = (name) => __aulaTheme(name);
            const list = () => right({{ root: 'playlist', title: '', playlists: [{{ id: 'all', title: '' }}], videos }});
            return steps([], async () => {{ {task}; return {{ value: 'it ran' }}; }}, {{ list }});
        }};"
    ));
    let command = aula_command::Command {
        video: Some("v".to_owned()),
        ..aula_command::Command::new(CommandName::Check)
    };
    support::program(&modules).run(&command, host)
}

const WRONG: &[(&str, &str)] = &[("index.ts", "\nexport const side: number = \"a\";\n")];

#[test]
fn the_code_after_the_entry_runs_when_its_types_are_correct() {
    let body = "await entry()";
    let good = project("good", &[("index.ts", "export const side: number = 1;\n")]);
    assert_eq!(run(&good, body, Disk::default()), (Ok(1), RAN.to_owned()));
    let wrong = run(&project("wrong", WRONG), body, Disk::default());
    assert_eq!(wrong, (Ok(1), "TS2322 index.ts:2".to_owned()));
}

#[test]
fn a_lazy_part_runs_when_its_types_are_correct() {
    let list = "export type Chapter = () => Promise<{ default: number }>;
export const chapters: Chapter[] = [
  () => import(\"./one.ts\"),
  () => import(\"./two.ts\"),
];
";
    let kit = ("kit.ts", "export const side: string = 1;\n");
    let two = ("two.ts", "import { side } from \"./kit.ts\";\nexport default side;\n");
    let files = [("index.ts", list), ("one.ts", "export default 1;\n"), two, kit];
    let folder = project("lazy", &files);
    let one = run(&folder, "await entry(); await load('one')", Disk::default());
    assert_eq!(one, (Ok(1), format!("one\n{RAN}")));
    // The error at the `import()` of the list is one of the part.
    let both = "await entry(); await load('one'); await load('two')";
    let found = "one\nTS2322 index.ts:4, TS2322 kit.ts:1";
    assert_eq!(run(&folder, both, Disk::default()), (Ok(1), found.to_owned()));

    // The other parts of the list have their own errors, and a wrong part has its error at the list.
    let files = [("index.ts", list), ("one.ts", "export const other = 1;\n"), two, kit];
    let folder = project("no-default", &files);
    let body = "await entry(); await load('one')";
    let found = "TS2322 index.ts:3";
    assert_eq!(run(&folder, body, Disk::default()), (Ok(1), found.to_owned()));

    // Parts that load together show their errors together.
    let wrong = "export const text: string = 1;\nexport default 1;\n";
    let folder = project("together", &[("index.ts", list), ("one.ts", wrong), ("two.ts", wrong)]);
    let body = "await entry(); await Promise.all(['one', 'two'].map(load))";
    let found = "TS2322 one.ts:1, TS2322 two.ts:1";
    assert_eq!(run(&folder, body, Disk::default()), (Ok(1), found.to_owned()));
}

#[test]
fn the_check_gets_no_file_out_of_the_folder() {
    // The loader does not see an import of a type.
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
    // The folders of a build on a server: a link does not leave them.
    let files = Folders::open([folder.join("videos")]).expect("the folder opens");
    let ran = run(&folder, "await entry()", files);
    // With the text of the file, `side` and `link` have errors.
    let found = "import-outside index.ts:1, import-missing index.ts:2";
    assert_eq!(ran, (Ok(1), found.to_owned()));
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
    let ran = run(&folder, "await entry()", Disk::default());
    assert_eq!(ran, (Ok(1), RAN.to_owned()));
}

#[test]
fn an_import_with_an_error_does_not_hide_one_of_another_file() {
    let index = "import { a } from \"./a.ts\";\nimport type { b } from \"./b.ts\";\nexport const both: (string | typeof b)[] = [a];\n";
    let a = "import data from \"./data.json\" with { type: \"json\" };\nexport const a: string = data.side;\n";
    let b = "import data from \"./data.json\";\nexport const b = data;\n";
    let data = "{ \"side\": 1 }";
    let files = [("index.ts", index), ("a.ts", a), ("b.ts", b), ("data.json", data)];
    let ran = run(&project("same-import", &files), "await entry()", Disk::default());
    assert_eq!(ran, (Ok(1), "TS2322 a.ts:2, import-form b.ts:1".to_owned()));
}

#[test]
fn each_way_to_import_a_type_checks_its_file() {
    let side = "export type Side = number;\nexport const text: string = 1;\n";
    for index in [
        "import type { Side } from \"./side.ts\";\nexport const side: Side = 1;\n",
        "export const side: import(\"./side.ts\").Side = 1;\n",
    ] {
        let folder = project("import-type", &[("index.ts", index), ("side.ts", side)]);
        let ran = run(&folder, "await entry()", Disk::default());
        assert_eq!(ran, (Ok(1), "TS2322 side.ts:2".to_owned()));
    }
}

/// Imports that do not load a file when the code runs, one in each line of a module: the import, and the whole text of
/// its error, or `""`. The one error is that of aula, and not one of
/// TypeScript. A fix prints only with the first error that has it.
const NOT_RUN: &[(&str, &str)] = &[
    ("import type { A1 } from \"./a\"", ""),
    ("import type { A2 } from \"./types.d.ts\"", ""),
    ("import type A3 from \"./data.json\"", ""),
    ("export const l1 = () => import(\"./a.ts\")", ""),
    ("export const l2 = () => import(`./a.ts`)", ""),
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
        "export const l3 = () => import(\"kit/old.js\")",
        "module-error: the package \"kit\" is CommonJS: aula loads only ES modules",
    ),
    (
        "export const l4 = () => import(\"./clip.mp4\", { with: { type: \"json\" } })",
        "import-form: \"./clip.mp4\" is a clip: its import takes no `with`. remove it: write `import(\"./clip.mp4\")`",
    ),
    (
        "export const l5 = () => import(\"./style.css\")",
        "import-kind: \"./style.css\" is a .css file: aula does not load this type. aula loads modules (.ts, .mts, .js, .mjs), data (.json) and files with one of these extensions: mp4, webm, wav, mp3, png, jpg, jpeg, webp, gif, svg, ttf, otf",
    ),
];

#[test]
fn an_import_that_does_not_run_has_the_error_of_aula_and_no_other() {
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
    let ran = run_on(host, &folder, "await entry()", RunStop::default());
    assert_eq!(ran, Ok(1));
    // Each error is `  line:column error[code]: message`, and its fix is in the next line.
    let messages = output.stderr.take();
    let mut found = vec![String::new(); NOT_RUN.len()];
    for line in messages.lines().skip(1) {
        let line = line.trim_start();
        if let Some(fix) = line.strip_prefix("fix: ") {
            found
                .iter_mut()
                .rfind(|one| !one.is_empty())
                .expect("an error")
                .push_str(&format!(". {fix}"));
            continue;
        }
        let (at, error) = line.split_once(" error[").unwrap_or_else(|| panic!("{messages}"));
        let at: usize = at.split(':').next().and_then(|at| at.parse().ok()).expect("a line");
        assert_eq!(found[at - 1], "", "one error in each line: {messages}");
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
    let ran = run_on(host, &folder, "await entry()", stop);
    assert_eq!(ran, Err(RunError::Stopped));
    assert!(start.elapsed() < Duration::from_secs(10), "the run ended");
}

#[test]
fn the_code_does_not_wait_for_the_types_and_its_effects_do() {
    let read = Arc::default();
    let theme = theme(&["one"]);
    let files = [
        ("index.ts", ""),
        ("one.ts", "export default 1;"),
        ("after.txt", ""),
        ("theme.ts", &*theme),
    ];
    let files = BASE.iter().chain(&files);
    let files =
        files.map(|(name, text)| (Path::new(PROJECT).join(name), (*text).to_owned())).collect();
    let folders = [PROJECT.into(), "/project".into()].into();
    let memory = Memory { files, folders, read: Arc::clone(&read) };
    let (mut host, output) = support::host(memory);
    host.tsc = silent(&project("no-answer", &[]));
    let body = format!(
        "await entry();
        await (await entry()).__aulaTheme('one');
        try {{ host.wasm('file://{PROJECT}/after.txt') }} catch {{}}
        console.log('no')"
    );
    let stop = stop::stop_after(Duration::from_millis(500));
    let ran = run_on(host, Path::new("/project"), &body, stop);
    assert_eq!((ran, &**output.stdout.borrow()), (Err(RunError::Stopped), ""));
    assert!(read.lock().expect("no panic").contains("after.txt"), "the code of the part ran");
}

#[test]
fn the_text_of_the_entry_comes_when_the_types_of_the_command_pass() {
    let index = "declare const console: { log(text: string): void };
import \"./used.ts\";\nimport \"./other.ts\";\nconsole.log(\"entry\");\n";
    let wrong = "export const side: number = \"a\";\n";
    let files = |used| [("index.ts", index), ("used.ts", used), ("other.ts", wrong)];
    let checked = |name: &str, used: &'static str| {
        let folder = project(name, &files(used)).join("videos");
        let (host, output) = support::host(Disk::default());
        let ran = check(host, &folder, "used.ts", &["other.ts".to_owned()], "");
        assert_eq!(ran, Ok(1));
        (output.stdout.take(), errors(&output.stderr.take()))
    };
    let (text, _) = checked("text", "");
    assert!(text.starts_with("entry\n") && text.contains("it ran"), "{text}");
    let (text, errors) = checked("no-text", wrong);
    assert_eq!((&*text, &*errors), ("", "TS2322 used.ts:1"));
}

#[test]
fn a_type_error_ends_code_that_does_not_end() {
    let folder = project("endless", &[("index.ts", ""), ("one.ts", "export default 1;\n")]);
    fs::write(folder.join("videos/one.ts"), "export const side: number = \"a\";\nfor (;;) {}\n")
        .expect("the file is written");
    let body = "const { __aulaTheme } = await entry();
        const loads = __aulaTheme('one');
        await Promise.all([loads, Promise.resolve().then(() => console.log('no'))])";
    let ran = run(&folder, body, Disk::default());
    assert_eq!(ran, (Ok(1), "TS2322 one.ts:1".to_owned()));
}

const LAZY: &str = "import { side } from \"./kit.ts\";
export const twice: number = side * 2;
export const chapter: () => Promise<{ default: number }> = () => import(\"./one.ts\");
";
const GOOD: [(&str, &str); 3] =
    [("index.ts", LAZY), ("kit.ts", "export const side = 1;\n"), ("one.ts", "export default 1;\n")];
const WRONG_KIT: &str = "export const side = \"a\";\n";
const IN_INDEX: &str = "TS2362 index.ts:2";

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
    fn list(&self, _: &Path) -> io::Result<Vec<(String, Kind)>> {
        unused()
    }
    fn stat(&self, path: &Path, _: bool) -> io::Result<(Kind, u64)> {
        match self.files.get(path) {
            Some(text) => Ok((Kind::File, text.len() as u64)),
            None if self.folders.contains(path) => Ok((Kind::Folder, 0)),
            None => Err(io::ErrorKind::NotFound.into()),
        }
    }
    fn real(&self, path: &Path) -> io::Result<PathBuf> {
        Ok(path.to_owned())
    }
    fn open(&self, _: &Path) -> io::Result<Box<dyn Read>> {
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
    let chapters: String = (0..9).map(|at| format!("() => import(\"./{at}.ts\"), ")).collect();
    let mut files = BTreeMap::new();
    let mut index = String::new();
    for at in 0..VIDEOS {
        index += &format!("export {{ video as v{at} }} from \"./v{at}/index.ts\";\n");
        let video = format!(
            "import {{ type Chapter, one }} from \"../kit.ts\";
import type {{ Side }} from \"./side.ts\";
export const side: Side = one;
export const video: readonly Chapter[] = [{chapters}];
"
        );
        files.insert(format!("v{at}/index.ts"), video);
        files.insert(format!("v{at}/side.ts"), "export type Side = number;\n".to_owned());
        for chapter in 0..9 {
            files.insert(
                format!("v{at}/{chapter}.ts"),
                "import { one } from \"../kit.ts\";\nexport default one;\n".to_owned(),
            );
        }
    }
    let kit = "export type Chapter = () => Promise<{ default: number }>;\nexport const one = 1;\n";
    files.insert("kit.ts".to_owned(), kit.to_owned());
    files.insert("index.ts".to_owned(), index);
    files.extend(BASE.map(|(name, text)| (name.to_owned(), text.to_owned())));
    files.insert("theme.ts".to_owned(), theme(&["v7/2"]));
    // An error in each other video, and in another chapter of the video: no one asked for it.
    let wrong = "export const video: string = 1;\n";
    files.insert("v8/index.ts".to_owned(), wrong.to_owned());
    files.insert("v7/3.ts".to_owned(), wrong.to_owned());
    assert!(files.len() > 10_000);

    let unused: Vec<_> =
        (0..VIDEOS).filter(|at| *at != 7).map(|at| format!("v{at}/index.ts")).collect();
    let memory = |read: &Arc<Mutex<BTreeSet<String>>>| {
        let folders = (0..VIDEOS).map(|at| Path::new(PROJECT).join(format!("v{at}")));
        let files = files.iter().map(|(name, text)| (Path::new(PROJECT).join(name), text.clone()));
        Memory {
            files: files.collect(),
            folders: folders.chain([PROJECT.into(), "/project".into()]).collect(),
            read: Arc::clone(read),
        }
    };
    // The code of the entry imports the list of each video. The check adds only the last file.
    let mut expected: BTreeSet<String> = (0..VIDEOS).map(|at| format!("v{at}/index.ts")).collect();
    expected.extend(["index.ts", "kit.ts", "v7/2.ts", "v7/side.ts"].map(str::to_owned));
    expected.extend(BASE.map(|(name, _)| name.to_owned()));
    expected.insert("theme.ts".to_owned());
    let read = Arc::default();
    let (host, output) = support::host(memory(&read));
    let ran = check(host, Path::new(PROJECT), "v7/index.ts", &unused, "await load('v7/2')");
    let messages = output.stdout.take() + &output.stderr.take();
    assert_eq!((ran, messages.contains("it ran")), (Ok(1), true), "{messages}");
    assert_eq!(*read.lock().expect("no panic"), expected);

    // A run that does not say which videos it uses sees the error of each list.
    let ran = run(Path::new("/project"), "await entry()", memory(&Arc::default()));
    assert_eq!(ran, (Ok(1), "TS2322 v8/index.ts:1".to_owned()));
}

/// What a run of `Again` prints when the types are correct.
const LOADED: &str = "one\nerror: it ran\n";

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
        let body = "await entry(); await load('one')";
        let ran = run_in(kept, host, &self.folder, body, drawing.unwrap_or(INDEX), stop);
        let messages = output.stderr.take();
        let messages = if drawing.is_some() { messages } else { errors(&messages) };
        (ran, output.stdout.take() + &messages)
    }

    /// What a run prints: that the chapter loaded, or its errors. A new process must print the same.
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
    assert_eq!(project.prints(None), "import-missing index.ts:1");
    project.write("kit.ts", GOOD[1].1);
    assert_eq!(project.prints(None), LOADED);
    // A chapter gets a new file, with an error.
    project.write("one.ts", "import { more } from \"./more.ts\";\nexport default more;\n");
    project.write("more.ts", "export const more: number = \"a\";\n");
    assert_eq!(project.prints(None), "TS2322 more.ts:1");
    project.write("one.ts", GOOD[2].1);

    // A package is a link: to another package, and with other files.
    project.write("index.ts", &LAZY.replace("./kit.ts", "kit"));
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
    assert_eq!(project.prints(None), "module-error index.ts:1");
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
    project.write("index.ts", LAZY);

    // The code of `aula draw` is no file.
    let drawing = "import { side } from \"./kit.ts\";\nexport const twice: number = side * 2;\n";
    assert_eq!(project.prints(Some(drawing)), LOADED);
    let wrong = drawing.replace("number", "string");
    let error =
        "<stdin>.ts\n  2:14 error[TS2322]: Type 'number' is not assignable to type 'string'.\n";
    assert_eq!(project.prints(Some(&wrong)), error);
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
                let expected = if at % 2 == 0 { LOADED } else { "error[TS2322]" };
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
