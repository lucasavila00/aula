//! Several runs in one process: what the next run finds, and how another thread stops a run.

use std::collections::BTreeMap;
use std::fs;
use std::path::Path;
use std::sync::Arc;
use std::sync::mpsc::{Sender, channel};
use std::thread;
use std::time::Duration;

use crate::empty::{command, no_files};
use crate::opened;
use crate::seen::Seen;
use crate::steps::modules;
use crate::support::{TestHost, host, kept as kept_of, new_kept, program};
use aula_runtime::command::{Command, CommandName};
use aula_runtime::{Disk, Kept, Module, Program, RunError, RunStop};

/// The first run compiles the module, and the next one finds it. A run with another `Kept` does not.
#[test]
fn the_next_run_finds_the_compiled_module() {
    let folder = opened::folder("compiled", &["v"]);
    let file = folder.join("empty.wasm");
    fs::write(&file, b"\0asm\x01\0\0\0").expect("the file is written");
    let modules = modules(&format!(
        "const own = WebAssembly;
        export const serve = (_, host) => {{
            console.log(host.wasm('file://{}') instanceof own.Module);
            return steps([]);
        }};",
        file.display()
    ));
    let ran = |kept: &Arc<Kept>| {
        let program = Program { kept: Arc::clone(kept), ..program(&modules) };
        let (mut host, output) = host(Disk::default());
        host.cwd = folder.display().to_string();
        let ran = program.run(&Command::new(CommandName::Check), host);
        ran.map(|_| output.stdout.take().starts_with("true\n"))
    };
    let kept = new_kept();
    assert_eq!(ran(&kept), Ok(true));
    fs::remove_file(&file).expect("the file goes");
    assert_eq!(ran(&kept), Ok(true));
    let RunError::Code(error) = ran(&new_kept()).expect_err("the file is not there") else {
        panic!("another error")
    };
    assert!(error.contains("No such file or directory"), "{error}");
}

#[test]
fn the_next_run_finds_no_value_of_the_code() {
    let kept = new_kept();
    let text = |main: &str| {
        let modules = [("main.js".to_owned(), main.to_owned().into())].into();
        let (host, output) = host(no_files());
        let program = Program { kept: Arc::clone(&kept), ..program(&modules) };
        assert_eq!(program.run(&command(), host), Ok(1));
        output.stdout.take()
    };
    text("globalThis.value = 1; Array.prototype.value = 1;");
    let look = "console.log([typeof globalThis.value, typeof [].value].join());";
    assert_eq!(text(look), "undefined,undefined\n");
}

/// The code of `modules` starts and does not end. The run ends when another thread stops it.
fn stops(
    what: &str,
    modules: &BTreeMap<String, Module>,
    command: &Command,
    host: impl FnOnce(Sender<()>) -> TestHost + Send,
) {
    let stop = RunStop::default();
    let (starts, started) = channel();
    let ended = thread::scope(|scope| {
        let run = scope.spawn(|| {
            Program { stop: stop.clone(), ..program(modules) }.run(command, host(starts))
        });
        started.recv_timeout(Duration::from_secs(5)).expect("the code starts");
        stop.stop();
        run.join().expect("no panic")
    });
    assert_eq!(ended, Err(RunError::Stopped), "{what}");
}

/// JavaScript for `main.js`: a step calls `started()`, and the host then reads this file.
const STARTED: &str = "
    let started;
    const has = (host) => { started = () => { try { host.wasm('file:///started') } catch {} }; };";

/// The host of a run in a project with the video `id`. It sends a message when the code calls `started()`.
fn host_of(id: &str, starts: Sender<()>) -> TestHost {
    let read = move |path: &Path| {
        if path == Path::new("/started") {
            // The test can be at its end.
            let _ = starts.send(());
        }
    };
    let (mut host, _) = host(Seen { files: Disk::default(), read });
    host.cwd = opened::folder("kept", &[id]).display().to_string();
    // The run keeps its checks there.
    host.variables.insert("AULA_CACHE".to_owned(), format!("{}/cache", host.cwd));
    host
}

#[test]
fn another_thread_stops_a_run_that_does_not_end() {
    for (what, body) in [
        ("a loop", "for (;;);"),
        ("a timer", "await new Promise((done) => setTimeout(done, 3.6e6));"),
    ] {
        let main = format!("console.log('started'); {body}");
        let modules = [("main.js".to_owned(), main.into())].into();
        stops(what, &modules, &command(), |starts| {
            let (mut host, _) = host(no_files());
            host.wrote = Some(starts);
            host
        });
    }
    let main = format!(
        "{STARTED}
        export const serve = (_, host) => {{
            has(host);
            return steps(['v'], () => {{ started(); for (;;); }});
        }};"
    );
    let check = Command::new(CommandName::Check);
    stops("a loop in another isolate", &modules(&main), &check, |starts| host_of("v", starts));
}

/// Two runs share the cores. One has a step that does not end in one of the two places, and the steps of the other one
/// use the second place.
#[test]
fn a_step_that_does_not_end_does_not_stop_another_run() {
    let main = |ids: &str, step: &str| {
        modules(&format!(
            "{STARTED}
            export const serve = (_, host) => {{
                has(host);
                return steps([{ids}], () => {{ {step} }});
            }};"
        ))
    };
    let (endless, ends) = (
        main("'a'", "started(); for (;;);"),
        main("'a', 'b', 'c', 'd'", "return { value: 'ended' };"),
    );
    let check = Command::new(CommandName::Check);
    let kept = kept_of(2, 16 << 30);
    let stop = RunStop::default();
    let (starts, started) = channel();
    thread::scope(|scope| {
        let first = scope.spawn(|| {
            let kept = Arc::clone(&kept);
            Program { kept, stop: stop.clone(), ..program(&endless) }
                .run(&check, host_of("a", starts))
        });
        started.recv_timeout(Duration::from_secs(5)).expect("the code starts");
        let second = Program { kept: Arc::clone(&kept), ..program(&ends) };
        let (host, output) = opened::host_in("kept", &["a", "b", "c", "d"]);
        assert_eq!(second.run(&check, host), Ok(1));
        assert_eq!(output.stdout.take().matches("\"ended\"").count(), 4);
        stop.stop();
        assert_eq!(first.join().expect("no panic"), Err(RunError::Stopped));
    });
}
