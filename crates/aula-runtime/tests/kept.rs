//! Several runs in one process: what the next run finds, and how another thread stops a run.

#[path = "support/opened.rs"]
mod opened;
#[path = "support/project.rs"]
mod project;
#[path = "support/steps.rs"]
mod steps;
mod support;

use std::fs;
use std::path::Path;
use std::sync::Arc;
use std::sync::mpsc::channel;
use std::thread;
use std::time::Duration;

use aula_runtime::{Disk, Folders, Kept, Program, RunError, RunStop};
use opened::host_in;
use steps::STEPS;
use support::{host, program};

fn no_files() -> Folders {
    Folders::open::<&str>([]).expect("no folder opens")
}

fn new_kept() -> Arc<Kept> {
    Arc::new(Kept::new(4))
}

/// Runs `body` as the body of `run`, with `kept`: the text that it writes.
fn text(kept: &Arc<Kept>, body: &str) -> String {
    let main = format!("export async function run(command, host) {{ {body}; return 0; }}");
    let modules = [("main.js".to_owned(), main.into())].into();
    let (host, output) = host(no_files());
    let program = Program { kept: Arc::clone(kept), ..program(&modules) };
    assert_eq!(program.run(&support::command(), host), Ok(0));
    output.stdout.take()
}

/// The first run compiles the module, and the next one finds it. A run with another `Kept` does not.
#[test]
fn the_next_run_finds_the_compiled_module() {
    let folder = Path::new(env!("CARGO_TARGET_TMPDIR")).join("compiled");
    fs::create_dir_all(&folder).expect("the folder is made");
    let file = folder.join("empty.wasm");
    fs::write(&file, b"\0asm\x01\0\0\0").expect("the file is written");
    let main = format!(
        "const own = WebAssembly;
        export const run = (_, host) => host.wasm('file://{}') instanceof own.Module ? 0 : 1;",
        file.display()
    );
    let modules = [("main.js".to_owned(), main.into())].into();
    let ran = |kept: &Arc<Kept>| {
        let program = Program { kept: Arc::clone(kept), ..program(&modules) };
        program.run(&support::command(), host(Disk::default()).0)
    };
    let kept = new_kept();
    assert_eq!(ran(&kept), Ok(0));
    fs::remove_file(&file).expect("the file goes");
    assert_eq!(ran(&kept), Ok(0));
    let RunError::Code(error) = ran(&new_kept()).expect_err("the file is not there") else {
        panic!("another error")
    };
    assert!(error.contains("ENOENT"), "{error}");
}

#[test]
fn the_next_run_finds_no_value_of_the_code() {
    let kept = new_kept();
    text(&kept, "globalThis.value = 1; Array.prototype.value = 1");
    let look = "host.stdout([typeof globalThis.value, typeof [].value].join())";
    assert_eq!(text(&kept, look), "undefined,undefined");
}

/// The code of `main.js` writes a text and does not end. The run ends when another thread stops it.
fn stops(what: &str, main: &str) {
    let modules = [("main.js".to_owned(), main.to_owned().into())].into();
    let stop = RunStop::default();
    let (wrote, written) = channel();
    let ended = thread::scope(|scope| {
        let run = scope.spawn(|| {
            let (mut host, _) = host_in("kept", &[]);
            host.wrote = Some(wrote);
            Program { stop: stop.clone(), ..program(&modules) }.run(&support::command(), host)
        });
        written.recv_timeout(Duration::from_secs(5)).expect("the code writes");
        stop.stop();
        run.join().expect("no panic")
    });
    assert_eq!(ended, Err(RunError::Stopped), "{what}");
}

#[test]
fn another_thread_stops_a_run_that_does_not_end() {
    let run = |body: &str| {
        format!(
            "{STEPS}
             export const provided = {{}};
             export const serve = () => () => {{ for (;;); }};
             export async function run(command, host) {{ {body} }}"
        )
    };
    stops("a loop", &run("host.stdout('started'); for (;;);"));
    let timer = "host.stdout('started'); await new Promise((done) => setTimeout(done, 3.6e6));";
    stops("a timer", &run(timer));
    let isolate = "
        const call = goes(opened(host))(null);
        host.stdout('started');
        await call.catch(() => new Promise(() => {}));";
    stops("a loop in another isolate", &run(isolate));
}

/// Two runs share the cores. One has a step that does not end in one of the two places, and the steps of the other one
/// use the second place.
#[test]
fn a_step_that_does_not_end_does_not_stop_another_run() {
    let main = |serve: &str, run: &str| {
        let main = format!(
            "{STEPS}
             export const provided = {{}};
             export const serve = () => serves((value) => {{ {serve} }});
             export async function run(command, host) {{
                 const go = goes(opened(host));
                 {run}
             }}"
        );
        [("main.js".to_owned(), main.into())].into()
    };
    let endless = main("for (;;);", "const call = go(0); host.stdout('started'); await call;");
    let sum = main(
        "return { value };",
        "const all = await Promise.all([1, 2, 3, 4].map(go));
         return all.reduce((sum, { value }) => sum + value, 0);",
    );
    let kept = Arc::new(Kept::new(2));
    let stop = RunStop::default();
    let (wrote, written) = channel();
    thread::scope(|scope| {
        let first = scope.spawn(|| {
            let (mut host, _) = host_in("kept", &[]);
            host.wrote = Some(wrote);
            let kept = Arc::clone(&kept);
            Program { kept, stop: stop.clone(), ..program(&endless) }.run(&support::command(), host)
        });
        written.recv_timeout(Duration::from_secs(5)).expect("the code writes");
        let second = Program { kept: Arc::clone(&kept), ..program(&sum) };
        assert_eq!(second.run(&support::command(), host_in("kept", &[]).0), Ok(10));
        stop.stop();
        assert_eq!(first.join().expect("no panic"), Err(RunError::Stopped));
    });
}
