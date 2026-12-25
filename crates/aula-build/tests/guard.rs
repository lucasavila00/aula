//! A run with a guard: what each one shows when the other fails.

mod support;

use std::collections::BTreeMap;
use std::fs;
use std::path::Path;
use std::time::{Duration, Instant};

use aula_build::{Disk, Limits, Program, RunError};

/// What a run with a guard gives: its result, its stdout, and whether the file that it kept is there.
type Ran = (Result<i32, String>, String, bool);

/// Runs `body` next to the guard `guard`, in the folder `name`.
fn run(name: &str, guard: &str, body: &str) -> Ran {
    let folder = Path::new(env!("CARGO_TARGET_TMPDIR")).join("guard").join(name);
    let _ = fs::remove_dir_all(&folder);
    fs::create_dir_all(&folder).expect("the folder is made");
    let file = folder.join("kept.txt");
    let source = format!("export function guard(input, host) {{ {guard} }}");
    let main = format!(
        "export async function run(args, host) {{
            if (host.found != null) {{ host.stdout(`found ${{host.found}}`); return 1; }}
            const FILE = {file:?};
            host.guard('guard.js', 'input');
            const effects = () => {{
                host.answerGuard('go');
                host.stdout('made');
                host.fs.keep(FILE, new Uint8Array(2));
            }};
            {body}
        }}"
    );
    let modules = [("main.js", main), ("guard.js", source)];
    let modules: BTreeMap<_, _> = modules.map(|(name, text)| (name.to_owned(), text.into())).into();
    let limits = Limits::Run { memory: 256 << 20, time: Duration::from_secs(20) };
    let (host, output) = support::host(Disk);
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

/// A guard that takes some time after the answer of the run.
fn slow(end: &str) -> String {
    format!(
        "const answer = host.answer();
         for (const end = performance.now() + 300; performance.now() < end;) {{}}
         {end}"
    )
}

#[test]
fn what_the_run_made_waits_for_its_guard() {
    let passes = slow("return null");
    let gave = |made: Result<i32, &str>, text: &str, file| -> Ran {
        (made.map_err(str::to_owned), text.to_owned(), file)
    };
    assert_eq!(run("passes", &passes, "effects(); return 0"), gave(Ok(0), "made", true));
    let finds = slow("return input + ' ' + answer");
    let found = gave(Ok(1), "found input go", false);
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
        assert_eq!(run(name, &finds, body), found, "{name}");
    }
}

#[test]
fn what_waited_goes_out_while_the_code_is_busy() {
    let passes = slow("return null");
    // `stat` asks nothing of the guard. The run kept the file after its text.
    let body = "effects();
        const end = performance.now() + 5000;
        while (host.fs.stat(FILE) == null) {
            if (performance.now() > end) throw new Error('it waited for the end of the loop');
        }
        host.stdout(' more');
        return 0";
    let (made, text, file) = run("busy", &passes, body);
    assert_eq!((made, &*text, file), (Ok(0), "made more", true));
    // An error of what waited is that of the next output, or of the run.
    let fails = |then: &str| {
        let body = format!(
            "host.answerGuard('go');
             host.stdout('made');
             host.fs.keep('/dev/null/no', new Uint8Array(1));
             {then}
             return 0"
        );
        run("busy-fails", &passes, &body)
    };
    let busy = "for (const end = performance.now() + 1000; performance.now() < end;) {}";
    let output = "try { host.stdout(' more'); } catch (error) { host.stdout(` ${error.code}`); }";
    let (made, text, _) = fails(&format!("{busy} {output}"));
    assert_eq!((made, &*text), (Ok(0), "made EEXIST"));
    for then in [busy, "await new Promise((done) => setTimeout(done, 1000));"] {
        let (made, text, _) = fails(then);
        let error = made.expect_err("the file is not there");
        assert!(error.starts_with("EEXIST: "), "{error}");
        assert_eq!(text, "made");
    }
}

#[test]
fn an_error_of_one_does_not_hide_the_other() {
    let (passes, fails) = (slow("return null"), slow("throw new Error('no guard')"));
    let (made, text, file) = run("error", &passes, "effects(); throw new Error('a defect')");
    assert_eq!((made, &*text, file), (Err("Error: a defect".to_owned()), "made", true));
    let (made, text, file) = run("fails", &fails, "effects(); return 0");
    assert_eq!((made, &*text, file), (Err("Error: no guard".to_owned()), "made", true));
    let (made, ..) = run("both", &fails, "effects(); throw new Error('a defect')");
    assert_eq!(made, Err("Error: a defect\nError: no guard".to_owned()));
    let (made, ..) = run("fails-loop", &fails, "effects(); while (true) {}");
    assert_eq!(made, Err("Error: no guard".to_owned()));
}

#[test]
fn a_run_that_ends_first_stops_its_guard() {
    let start = Instant::now();
    let (made, text, _) = run("stops", "while (true) {}", "host.stdout('no bundle'); return 1");
    assert_eq!((made, &*text), (Ok(1), "no bundle"));
    assert!(start.elapsed() < Duration::from_secs(10), "the guard stopped");
}
