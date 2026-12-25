//! A run with the check of its types: what each one shows when the other fails, and which files the check reads.

mod support;

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use aula_build::{Disk, Files, Folders, Limits, Program, RunError};

/// What a run gives: its result, its stdout, and whether the file that it kept is there.
type Ran = (Result<i32, String>, String, bool);

/// A folder of the tests with the repository `files`, in its folder `videos`.
fn repository(name: &str, files: &[(&str, &str)]) -> PathBuf {
    let folder = Path::new(env!("CARGO_TARGET_TMPDIR")).join("guard").join(name);
    let _ = fs::remove_dir_all(&folder);
    fs::create_dir_all(folder.join("videos")).expect("the folder is made");
    for (file, text) in files {
        fs::write(folder.join("videos").join(file), text).expect("the file is written");
    }
    folder
}

/// Runs `body` next to the check of the repository in `folder`, whose entry is `videos/index.ts`.
/// `check` starts the check, and `effects` gives it the bundle and then has effects.
fn run(folder: &Path, body: &str, files: impl Files + 'static) -> Ran {
    let (root, file) = (folder.join("videos"), folder.join("kept.txt"));
    let main = format!(
        "export async function run(args, host) {{
            if (host.found != null) {{
                const shown = host.found.map(({{ code, location: at }}) => `${{code}} ${{at.file}}:${{at.line}}`);
                host.stdout(`found ${{shown.join(', ')}}`);
                return 1;
            }}
            const FILE = {file:?};
            const part = (name) => [`file:///made/${{name}}.js`, `${{name}}.ts`];
            const load = (name) => host.importModule(part(name)[0], () => 'export default 1');
            const check = () => host.types.start({{
                root: {root:?},
                folder: '',
                entry: 'entry.ts',
                text: 'import * as videos from \"./index.ts\";\\nexport default videos;\\n',
                types: '/none',
                provided: [],
            }});
            const effects = () => {{
                host.types.bundled({{ broken: [], found: [], parts: ['one', 'two'].map(part) }});
                host.stdout('made');
                host.fs.keep(FILE, new Uint8Array(2));
            }};
            check();
            {body}
        }}"
    );
    let modules = BTreeMap::from([("main.js".to_owned(), main.into())]);
    let limits = Limits::Run { memory: 256 << 20, time: Duration::from_secs(20) };
    let (host, output) = support::host(files);
    let made = Program { modules: &modules, entry: "main.js", limits }.run(&[], host);
    let made = made.map_err(|error| match error {
        RunError::Code(text) => text
            .lines()
            .filter(|line| !line.trim_start().starts_with("at "))
            .collect::<Vec<_>>()
            .join("\n"),
        other => other.to_string(),
    });
    (made, output.stdout.take(), file.exists())
}

const GOOD: &[(&str, &str)] = &[("index.ts", "export const side: number = 1;\n")];
const WRONG: &[(&str, &str)] = &[("index.ts", "\nexport const side: number = \"a\";\n")];

#[test]
fn what_the_run_made_waits_for_its_types() {
    let gave = |made: Result<i32, &str>, text: &str, file| -> Ran {
        (made.map_err(str::to_owned), text.to_owned(), file)
    };
    let good = repository("passes", GOOD);
    assert_eq!(run(&good, "effects(); return 0", Disk), gave(Ok(0), "made", true));
    let found = gave(Ok(1), "found TS2322 index.ts:2", false);
    for (name, body) in [
        ("finds", "effects(); return 0"),
        ("finds-error", "effects(); throw new Error('a defect')"),
        ("finds-loop", "effects(); while (true) {}"),
        ("finds-wait", "effects(); await new Promise((done) => setTimeout(done, 1e6)); return 0"),
        (
            "finds-write",
            "effects(); host.fs.writeFile('/dev/null/no', new Uint8Array(1)); return 0",
        ),
    ] {
        assert_eq!(run(&repository(name, WRONG), body, Disk), found, "{name}");
    }
}

#[test]
fn a_lazy_part_is_checked_when_it_loads() {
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
    let one = run(&folder, "effects(); await load('one'); return 0", Disk);
    assert_eq!(one, (Ok(0), "made".to_owned(), true));
    // The error at the `import()` of the list is one of the part.
    let found = "found TS2322 index.ts:4, TS2322 kit.ts:1";
    let both = run(&folder, "effects(); await load('one'); await load('two'); return 0", Disk);
    assert_eq!((both.0, &*both.1), (Ok(1), found));
    // The code of a part does not run before the question.
    let loop_of_two = "effects();
        await host.importModule(part('two')[0], () => 'for (;;);');
        return 0";
    let (made, text, _) = run(&folder, loop_of_two, Disk);
    assert_eq!((made, &*text), (Ok(1), found));

    // Parts that load together show their errors together.
    let wrong = "export const text: string = 1;\nexport default 1;\n";
    let folder =
        repository("together", &[("index.ts", list), ("one.ts", wrong), ("two.ts", wrong)]);
    let body = "effects(); await Promise.all(['one', 'two'].map(load)); return 0";
    let (made, text, _) = run(&folder, body, Disk);
    assert_eq!((made, &*text), (Ok(1), "found TS2322 one.ts:1, TS2322 two.ts:1"));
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
    let (made, text, _) = run(&folder, "effects(); return 0", files);
    // With the text of the file, `side` and `link` have errors.
    assert_eq!((made, &*text), (Ok(1), "found import-outside index.ts:1, TS2307 index.ts:2"));
}

#[test]
fn what_waited_goes_out_while_the_code_is_busy() {
    let good = repository("busy", GOOD);
    // `stat` asks nothing of the guard. The run kept the file after its text.
    let body = "effects();
        const end = performance.now() + 10000;
        while (host.fs.stat(FILE) == null) {
            if (performance.now() > end) throw new Error('it waited for the end of the loop');
        }
        host.stdout(' more');
        return 0";
    let (made, text, file) = run(&good, body, Disk);
    assert_eq!((made, &*text, file), (Ok(0), "made more", true));
    // An error of what waited is that of the next output, or of the run.
    let fails = |then: &str| {
        let body = format!(
            "host.types.bundled({{ broken: [], found: [], parts: [] }});
             host.stdout('made');
             host.fs.keep('/dev/null/no', new Uint8Array(1));
             {then}
             return 0"
        );
        run(&good, &body, Disk)
    };
    // `writeFile` waits for the guard, and has the error.
    let (made, text, _) = fails(
        "try { host.fs.writeFile(FILE, new Uint8Array(1)); } catch (error) { host.stdout(` ${error.code}`); }",
    );
    assert_eq!((made, &*text), (Ok(0), "made EEXIST"));
    let (made, text, _) = fails("");
    let error = made.expect_err("the file is not there");
    assert!(error.starts_with("EEXIST: "), "{error}");
    assert_eq!(text, "made");
}

#[test]
fn an_error_of_the_run_shows_when_the_types_are_correct() {
    let good = repository("error", GOOD);
    let (made, text, file) = run(&good, "effects(); throw new Error('a defect')", Disk);
    assert_eq!((made, &*text, file), (Err("Error: a defect".to_owned()), "made", true));
}

#[test]
fn a_run_that_ends_first_stops_its_check() {
    let start = Instant::now();
    let body = "host.stdout('no bundle'); return 1";
    let (made, text, _) = run(&repository("stops", WRONG), body, Disk);
    assert_eq!((made, &*text), (Ok(1), "no bundle"));
    assert!(start.elapsed() < Duration::from_secs(10), "the check stopped");
}
