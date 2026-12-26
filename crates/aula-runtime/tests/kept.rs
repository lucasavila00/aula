//! Several runs in one process: what the next run finds, and how another thread stops a run.

mod support;

use std::sync::Arc;
use std::sync::mpsc::channel;
use std::thread;

use aula_runtime::{Folders, Kept, Limits, Program, RunError, RunStop};
use support::{host, program};

const LIMITS: Limits = Limits::Machine { memory: 1 << 30 };

fn no_files() -> Folders {
    Folders::open::<&str>([]).expect("no folder opens")
}

/// Runs `body` as the body of `run`, with `kept`: the text that it writes.
fn text(kept: &Arc<Kept>, body: &str) -> String {
    let main = format!("export async function run(args, host) {{ {body}; return 0; }}");
    let modules = [("main.js".to_owned(), main.into())].into();
    let (host, output) = host(no_files());
    let program = Program { kept: Arc::clone(kept), ..program(&modules, LIMITS) };
    assert_eq!(program.run(&[], host), Ok(0));
    output.stdout.take()
}

/// The first run compiles the module, and the next one finds it. A run with another `Kept` does not.
#[test]
fn the_next_run_finds_the_compiled_module() {
    let keep =
        "const module = await WebAssembly.compile(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]));
                host.wasm.keep('empty', module)";
    let get = "host.stdout(String(host.wasm.get('empty') instanceof WebAssembly.Module))";
    let kept = Arc::default();
    text(&kept, keep);
    assert_eq!(text(&kept, get), "true");
    assert_eq!(text(&Arc::default(), get), "false");
}

#[test]
fn the_next_run_finds_no_value_of_the_code() {
    let kept = Arc::default();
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
            let (mut host, _) = host(no_files());
            host.wrote = Some(wrote);
            Program { stop: stop.clone(), ..program(&modules, LIMITS) }.run(&[], host)
        });
        written.recv().expect("the code writes");
        stop.stop();
        run.join().expect("no panic")
    });
    assert_eq!(ended, Err(RunError::Stopped), "{what}");
}

#[test]
fn another_thread_stops_a_run_that_does_not_end() {
    let run = |body: &str| {
        format!(
            "export const serve = () => () => {{ for (;;); }};
             export async function run(args, host) {{ {body} }}"
        )
    };
    stops("a loop", &run("host.stdout('started'); for (;;);"));
    let timer = "host.stdout('started'); await new Promise((done) => setTimeout(done, 3.6e6));";
    stops("a timer", &run(timer));
    let isolate = "
        const call = host.isolates.run(host.isolates.add(null), null);
        host.stdout('started');
        await call.catch(() => new Promise(() => {}));";
    stops("a loop in another isolate", &run(isolate));
}
