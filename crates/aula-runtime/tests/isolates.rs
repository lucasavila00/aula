//! The other isolates of a run: what they do at the same time, how they end, and what they cannot do.

#[path = "support/runs.rs"]
mod runs;
mod support;

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{Receiver, channel};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use std::{fs, io, thread};

use aula_runtime::{Files, Folders, Kept, Kind, Limits, Module, Program, RunError};
use runs::{LIMITS, MEMORY, run_with, text_in};
use support::{Output, host, program};

fn folders(roots: &[&Path]) -> Folders {
    Folders::open(roots).expect("the folders open")
}

/// A run whose function `serve` gives `task`, a function of the calls, and whose `run` has the body `run`. There, `go(value)`
/// gives a call to an isolate.
fn run(serve: &str, run: &str, limits: Limits) -> Result<(i32, Output), RunError> {
    let main = format!(
        "export async function serve(start, host) {{ {serve} }}
         export async function run(args, host) {{
             const start = host.isolates.add({{ base: 100 }});
             const go = (value) => host.isolates.run(start, value);
             {run}
             return 0;
         }}"
    );
    run_with(&main, &[], limits, folders(&[]))
}

/// The output of a run with the limits of the tests.
fn output(serve: &str, body: &str) -> String {
    run(serve, body, LIMITS).expect("the run ends").1.stdout.take()
}

/// Each result is that of its call, with a copy of its value and the output of that call. The isolates have the module
/// that the run compiled.
#[test]
fn isolates_do_the_calls_of_a_run() {
    let serve = "
        console.log('loaded');
        const { exports } = await WebAssembly.instantiate(host.wasm.get('empty'), {});
        return async ({ i, bytes }) => {
            console.log(`call ${i}`);
            await new Promise((done) => setTimeout(done, 5));
            return { value: { sum: start.base + i, bytes, none: undefined, exports: Object.keys(exports) } };
        };";
    let run = "
        const module = await WebAssembly.compile(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]));
        host.wasm.keep('empty', module);
        const calls = Array.from({ length: 20 }, (_, i) => go({ i, bytes: new Uint8Array([i]) }));
        for (const [i, { value, printed }] of (await Promise.all(calls)).entries()) {
            if (value.sum !== 100 + i || value.bytes[0] !== i || !('none' in value)) throw new Error(`call ${i}`);
            if (JSON.stringify(printed) !== `[{\"message\":false,\"text\":\"call ${i}\\\\n\"}]`) throw new Error(JSON.stringify(printed));
        }
        host.stdout('done');";
    assert_eq!(output(serve, run), "done");
}

/// After an error, and after `last`, the next call gets a new isolate.
#[test]
fn an_isolate_that_ended_gets_a_new_one() {
    let serve = "
        let calls = 0;
        return (what) => {
            calls += 1;
            if (what === 'throw') throw new Error('no');
            return { value: calls, last: what === 'last' };
        };";
    let run = "
        const all = [];
        for (const what of ['a', 'b', 'throw', 'a', 'last', 'a'])
            all.push(await go(what).then(({ value }) => value, (error) => error.message.split('\\n')[0]));
        host.stdout(all.join());";
    // One call at a time needs one isolate.
    assert_eq!(output(serve, run), "1,2,Error: no,1,2,1");
}

#[test]
fn an_isolate_that_does_not_start_is_an_error_of_the_call() {
    let error = "await go(1).catch((error) => host.stdout(error.message.split('\\n')[0]));";
    assert_eq!(output("throw new Error('no start')", error), "Error: no start");
    assert_eq!(output("return 1", error), "serve of main.js gave no function");
    let none = "return host.isolates.run(host.isolates.add(1), 1).catch((error) => error.message)";
    let none = text_in(none, folders(&[]));
    assert_eq!(none.as_deref(), Ok("main.js exports no function serve"));
}

/// The end of the run ends each isolate, whatever it does.
#[test]
fn the_isolates_end_with_the_run() {
    let start = Instant::now();
    let endless = "return () => { for (;;); }";
    assert_eq!(output(endless, "void go(1); void go(2); host.stdout('end');"), "end");
    let failed = run(endless, "void go(1); void go(2); throw new Error('stop')", LIMITS);
    assert!(matches!(failed, Err(RunError::Code(error)) if error.starts_with("Error: stop")));
    assert!(start.elapsed() < Duration::from_secs(5));
}

/// The limits are for all the isolates of a run together.
#[test]
fn a_limit_ends_all_the_isolates() {
    // No isolate is over the limit alone.
    let hold = format!(
        "const all = [];
         for (let i = 0; i < {}; i++) {{ all.push(new Uint8Array(1e6).fill(1)); await null; }}
         for (;;) await new Promise((done) => setTimeout(done, 1));",
        MEMORY / 1_600_000
    );
    let ran =
        run(&format!("return async () => {{ {hold} }}"), &format!("void go(1); {hold}"), LIMITS);
    assert_eq!(ran.map(|(code, _)| code), Err(RunError::Memory(MEMORY)));

    let four = "await Promise.all([1, 2, 3, 4].map(go));";
    let time = Duration::from_millis(500);
    let limits = Limits::Run { memory: MEMORY, time };
    let ran = run("return () => { for (;;); }", four, limits).map(|(code, _)| code);
    assert_eq!(ran, Err(RunError::Time(time)));

    // A run of a person has the limit of the JavaScript heap: an isolate over it ends the run.
    let limits = Limits::Machine { memory: 256 << 20 };
    let full = "return () => { const all = []; for (;;) all.push({ all }); }";
    let ran = run(full, "await go(1).catch(() => host.stdout('caught'));", limits);
    assert!(matches!(ran, Err(RunError::Memory(_))), "{ran:?}");
}

/// An isolate reads the files of the run and keeps files, and changes nothing else.
#[test]
fn an_isolate_has_no_more_than_the_run() {
    let folder = std::env::temp_dir().join(format!("aula-isolates-{}", std::process::id()));
    fs::create_dir_all(&folder).expect("a folder");
    fs::write(folder.join("a.txt"), "in").expect("a file");
    let main = format!(
        "const text = (error) => `${{error.code ?? ''}} ${{error.cause?.message ?? error.message}}`.trim();
         const tried = async (f) => {{ try {{ return String(await f()); }} catch (error) {{ return text(error); }} }};
         export const serve = (_, host) => async () => ({{ value: [
             await tried(() => new TextDecoder().decode(host.fs.readFile('{0}/a.txt'))),
             await tried(() => host.fs.readFile('/etc/passwd')),
             await tried(() => host.ffmpeg([])),
             await tried(() => host.install('{0}', '1.0.0', false)),
             await tried(() => host.fetch('https://example.com/', {{ method: 'GET', headers: {{}} }})),
             await tried(() => host.fs.writeFile('{0}/a.txt', new Uint8Array(1))),
             await tried(() => host.fs.mkdir('{0}/new')),
             await tried(() => host.fs.keep('{0}/kept.txt', new TextEncoder().encode('kept'))),
             'isolates' in host || 'types' in host,
             Object.getOwnPropertyNames(globalThis).includes('host'),
         ] }});
         export async function run(args, host) {{
             const {{ value }} = await host.isolates.run(host.isolates.add(null), null);
             host.stdout([...value, new TextDecoder().decode(host.fs.readFile('{0}/kept.txt'))].join('|'));
             return 0;
         }}",
        folder.display()
    );
    let ran = run_with(&main, &[], LIMITS, folders(&[&folder]));
    let (_, output) = ran.expect("the run ends");
    fs::remove_dir_all(&folder).expect("the folder goes");
    let refused = "only the first isolate of a run does this";
    let output = output.stdout.take();
    let parts: Vec<&str> = output.split('|').collect();
    assert_eq!(parts[0], "in");
    assert!(parts[1].starts_with("EACCES"), "{output}");
    assert!(parts[3].starts_with("EACCES"), "{output}");
    for part in [2, 4, 5, 6] {
        assert_eq!(parts[part], refused, "{output}");
    }
    assert_eq!(parts[7..], ["undefined", "false", "false", "kept"], "{output}");
}

/// The sentences that run at the same time follow the cores and the memory limit. Another isolate runs one.
#[test]
fn the_voice_has_the_threads_that_the_memory_holds() {
    let main = "
        export const serve = (_, host) => () => ({ value: host.voice.atOnce });
        export async function run(args, host) {
            const { value } = await host.isolates.run(host.isolates.add(null), null);
            host.stdout([host.voice.atOnce, value].join());
            return 0;
        }";
    let at_once = |cores: u32, memory: usize| {
        let modules = [("main.js".to_owned(), main.to_owned().into())].into();
        let limits = Limits::Run { memory, time: Duration::from_secs(10) };
        let (mut host, output) = host(folders(&[]));
        host.cores = cores;
        let ran = program(&modules, limits).run(&[], host);
        assert_eq!(ran, Ok(0));
        output.stdout.take()
    };
    assert_eq!(at_once(64, 4 << 30), "12,1");
    assert_eq!(at_once(4, 4 << 30), "4,1");
    assert_eq!(at_once(64, 512 << 20), "1,1");
}

/// Files whose only file has its bytes when the test sends a message.
struct Held(Mutex<Receiver<()>>);

/// A function of `Files` that no code of the test calls.
fn unused<T>() -> io::Result<T> {
    Err(io::ErrorKind::Unsupported.into())
}

impl Files for Held {
    fn read(&self, _: &Path) -> io::Result<Vec<u8>> {
        self.0
            .lock()
            .expect("no panic")
            .recv_timeout(Duration::from_secs(5))
            .expect("the test sends");
        Ok(Vec::new())
    }
    fn write(&self, _: &Path, _: &[u8]) -> io::Result<()> {
        unused()
    }
    fn list(&self, _: &Path) -> io::Result<Vec<(String, Kind)>> {
        unused()
    }
    fn stat(&self, _: &Path, _: bool) -> io::Result<(Kind, u64)> {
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
    fn rename(&self, _: &Path, _: &Path) -> io::Result<()> {
        unused()
    }
    fn real(&self, _: &Path) -> io::Result<PathBuf> {
        unused()
    }
}

/// The most time of a step in the two tests of it.
const STEP: Duration = Duration::from_millis(500);

/// The modules of a run that gives `task`, a function, one call.
fn one_step(task: &str) -> BTreeMap<String, Module> {
    let main = format!(
        "export const serve = (_, host) => {task};
         export async function run(args, host) {{
             const {{ value }} = await host.isolates.run(host.isolates.add(null), null);
             return value;
         }}"
    );
    [("main.js".to_owned(), main.into())].into()
}

/// The step of one run ends with its time. The next run has the place of it.
#[test]
fn a_step_with_no_end_ends_its_run() {
    let kept = Arc::new(Kept::new(1));
    let ran = |task: &str| {
        let modules = one_step(task);
        let program = Program { kept: Arc::clone(&kept), step: STEP, ..program(&modules, LIMITS) };
        program.run(&[], host(folders(&[])).0)
    };
    assert_eq!(ran("() => { for (;;); }"), Err(RunError::Step(STEP)));
    // A module that the code of the run loads, as a chapter: the first isolate runs it.
    let chapter = "
        export async function run(args, host) {
            await host.importModule('file:///made/chapter.js', () => 'for (;;) {}');
            return 0;
        }";
    let modules = [("main.js".to_owned(), chapter.to_owned().into())].into();
    let program = Program { step: STEP, ..program(&modules, LIMITS) };
    assert_eq!(program.run(&[], host(folders(&[])).0), Err(RunError::Step(STEP)));
    assert_eq!(ran("() => ({ value: 7 })"), Ok(7));
}

/// The job of the step ends after the most time of a step.
#[test]
fn a_step_that_waits_for_a_job_is_not_a_loop() {
    let modules = one_step(
        "() => host.draw.firstFrame('scene').then(() => ({ value: 1 }), () => ({ value: 2 }))",
    );
    let (send, held) = channel();
    let job = thread::spawn(move || {
        thread::sleep(STEP * 2);
        send.send(()).expect("the job waits");
    });
    let program = Program { step: STEP, ..program(&modules, LIMITS) };
    // The empty file is no scene.
    assert_eq!(program.run(&[], host(Held(Mutex::new(held))).0), Ok(2));
    job.join().expect("no panic");
}

/// The memory is free when the run gives its calls, and it is not when the threads start their isolates: one isolate does
/// all the calls.
#[test]
fn with_little_free_memory_one_isolate_does_all_the_calls() {
    let main = "
        let calls = 0;
        export const serve = () => async () => {
            await new Promise((done) => setTimeout(done, 5));
            return { value: ++calls };
        };
        export async function run(args, host) {
            const start = host.isolates.add(null);
            const all = await Promise.all([1, 2, 3, 4].map(() => host.isolates.run(start, null)));
            host.stdout(all.map(({ value }) => value).sort().join());
            return 0;
        }";
    let modules = [("main.js".to_owned(), main.to_owned().into())].into();
    let (mut host, output) = host(folders(&[]));
    let run = thread::current().id();
    host.free = Arc::new(move || if thread::current().id() == run { 5 << 32 } else { 0 });
    let limits = Limits::Machine { memory: 1 << 30 };
    assert_eq!(program(&modules, limits).run(&[], host), Ok(0));
    assert_eq!(output.stdout.take(), "1,2,3,4");
}
