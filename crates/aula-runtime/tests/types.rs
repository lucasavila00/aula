//! A run with the check of its types: which code runs, and which files the check reads.

#[path = "support/stop.rs"]
mod stop;
mod support;

use std::collections::BTreeMap;
use std::fs::{self, Permissions};
use std::os::unix::fs::PermissionsExt as _;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{Duration, Instant};

use aula_runtime::{Disk, Files, Folders, Program, RunError, RunStop};
use support::TestHost;

/// What a run gives: its result, and its stdout.
type Ran = (Result<i32, RunError>, String);

/// A folder of the tests with the repository `files`, in its folder `videos`.
fn repository(name: &str, files: &[(&str, &str)]) -> PathBuf {
    let folder = Path::new(env!("CARGO_TARGET_TMPDIR")).join("types").join(name);
    let _ = fs::remove_dir_all(&folder);
    fs::create_dir_all(folder.join("videos")).expect("the folder is made");
    for (file, text) in files {
        fs::write(folder.join("videos").join(file), text).expect("the file is written");
    }
    folder
}

/// Checks the repository in `folder`, whose entry is `videos/index.ts`, and runs `body` when the types of the entry are
/// correct. There, `load` loads a lazy part, whose code writes its name.
fn run(folder: &Path, body: &str, files: impl Files + 'static) -> Ran {
    let (host, output) = support::host(files);
    let made = run_on(host, folder, body, RunStop::default());
    (made, output.stdout.take())
}

/// As `run`, on `host` and with a limit of the time.
fn run_on(host: TestHost, folder: &Path, body: &str, stop: RunStop) -> Result<i32, RunError> {
    let root = folder.join("videos");
    let main = format!(
        "export async function run(args, host) {{
            const part = (name) => [`file:///made/${{name}}.js`, `${{name}}.ts`];
            const load = (name) => host.importModule(part(name)[0], () => `console.log('${{name}}')`);
            const errors = host.types.start({{
                root: {root:?},
                folder: '',
                entry: 'entry.ts',
                text: 'import * as videos from \"./index.ts\";\\nexport default videos;\\n',
                types: '/none',
                provided: [],
            }});
            const shown = errors.then((all) => {{
                host.stdout(all.map(({{ code, location: at }}) => `${{code}} ${{at.file}}:${{at.line}}`).join(', '));
                return 1;
            }});
            const checked = () => host.types.bundled({{ broken: [], found: [], parts: ['one', 'two'].map(part) }});
            const work = async () => {{ {body} }};
            return await Promise.race([shown, work()]);
        }}"
    );
    let modules = BTreeMap::from([("main.js".to_owned(), main.into())]);
    Program { stop, ..support::program(&modules) }.run(&[], host)
}

const WRONG: &[(&str, &str)] = &[("index.ts", "\nexport const side: number = \"a\";\n")];

#[test]
fn the_code_after_the_entry_runs_when_its_types_are_correct() {
    let body = "await checked(); host.stdout('ran'); return 0";
    let good = repository("good", &[("index.ts", "export const side: number = 1;\n")]);
    assert_eq!(run(&good, body, Disk::default()), (Ok(0), "ran".to_owned()));
    let wrong = run(&repository("wrong", WRONG), body, Disk::default());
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
    let folder = repository("lazy", &files);
    let one = run(&folder, "await checked(); await load('one'); return 0", Disk::default());
    assert_eq!(one, (Ok(0), "one\n".to_owned()));
    // The error at the `import()` of the list is one of the part.
    let both = "await checked(); await load('one'); await load('two'); return 0";
    let found = "one\nTS2322 index.ts:4, TS2322 kit.ts:1";
    assert_eq!(run(&folder, both, Disk::default()), (Ok(1), found.to_owned()));

    // Parts that load together show their errors together.
    let wrong = "export const text: string = 1;\nexport default 1;\n";
    let folder =
        repository("together", &[("index.ts", list), ("one.ts", wrong), ("two.ts", wrong)]);
    let body = "await checked(); await Promise.all(['one', 'two'].map(load)); return 0";
    let found = "TS2322 one.ts:1, TS2322 two.ts:1";
    assert_eq!(run(&folder, body, Disk::default()), (Ok(1), found.to_owned()));
}

#[test]
fn the_check_gets_no_file_out_of_the_folder() {
    // The bundler does not see an import of a type.
    let index = "import type { Side } from \"../outside.ts\";
import type { Link } from \"./link.ts\";
export const side: Side = 1;
export const link: Link = 1;
";
    let folder = repository("outside", &[("index.ts", index)]);
    let outside = "export type Side = string;\nexport type Link = string;\n";
    fs::write(folder.join("outside.ts"), outside).expect("the file is written");
    std::os::unix::fs::symlink(folder.join("outside.ts"), folder.join("videos/link.ts"))
        .expect("the link is made");
    // The folders of a build on a server: a link does not leave them.
    let files = Folders::open([folder.join("videos")]).expect("the folder opens");
    let ran = run(&folder, "await checked(); return 0", files);
    // With the text of the file, `side` and `link` have errors.
    let found = "import-outside index.ts:1, TS2307 index.ts:2";
    assert_eq!(ran, (Ok(1), found.to_owned()));
}

#[test]
fn a_run_that_ends_first_stops_its_check() {
    let start = Instant::now();
    let ran =
        run(&repository("stops", WRONG), "host.stdout('no bundle'); return 1", Disk::default());
    assert_eq!(ran, (Ok(1), "no bundle".to_owned()));
    assert!(start.elapsed() < Duration::from_secs(10), "the check stopped");
}

#[test]
fn a_stop_ends_a_run_that_waits_for_its_types() {
    let folder = repository("late", WRONG);
    let (mut host, _) = support::host(Disk::default());
    // It gives no answer. This process never has it open to write: a process that starts then would make it busy.
    let (script, late) = (folder.join("script"), folder.join("tsc"));
    fs::write(&script, "#!/bin/sh\nexec sleep 300\n").expect("the script is written");
    fs::set_permissions(&script, Permissions::from_mode(0o755)).expect("the script can start");
    let copied = Command::new("cp").args([&script, &late]).status().expect("cp starts");
    assert!(copied.success());
    host.tsc = late;
    let start = Instant::now();
    let stop = stop::stop_after(Duration::from_millis(500));
    let ran = run_on(host, &folder, "await checked(); return 0", stop);
    assert_eq!(ran, Err(RunError::Stopped));
    assert!(start.elapsed() < Duration::from_secs(10), "the run ended");
}
