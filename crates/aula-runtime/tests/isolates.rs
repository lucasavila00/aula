//! The other isolates of a run: what they do at the same time, how they end, and what they cannot do.

#[path = "support/opened.rs"]
mod opened;
#[path = "support/project.rs"]
mod project;
#[path = "support/seen.rs"]
mod seen;
#[path = "support/steps.rs"]
mod steps;
mod support;

use std::collections::BTreeMap;
use std::path::Path;
use std::sync::mpsc::channel;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use std::{fs, thread};

use aula_runtime::{Folders, Kept, Module, Program, RunError};
use opened::host_in;
use seen::Seen;
use steps::STEPS;
use support::{Output, host, program};

/// Runs `main.js`, whose source is `main`, in the project `name`. The code reaches the project and `more`.
fn ran(name: &str, main: &str, more: &[&Path]) -> Result<(i32, Output), RunError> {
    let modules = [("main.js".to_owned(), main.to_owned().into())].into();
    let (host, output) = host_in(name, more);
    program(&modules).run(&support::command(), host).map(|code| (code, output))
}

fn folders(roots: &[&Path]) -> Folders {
    Folders::open(roots).expect("the folders open")
}

/// A run in the project `name` whose function `serve` gives `task`, a function of the calls, and whose `run` has the body `run`. There, `go(value)`
/// gives a call to an isolate.
fn run(name: &str, serve: &str, run: &str) -> Result<(i32, Output), RunError> {
    let main = format!(
        "{STEPS}
         export const provided = {{}};
         export async function serve(host) {{ {serve} }}
         export async function run(command, host) {{
             const go = goes(opened(host));
             {run}
             return 0;
         }}"
    );
    ran(name, &main, &[])
}

/// The output of a run with the limits of the tests.
fn output(name: &str, serve: &str, body: &str) -> String {
    run(name, serve, body).expect("the run ends").1.stdout.take()
}

/// Each result is that of its call, with the output of that call.
#[test]
fn isolates_do_the_calls_of_a_run() {
    let serve = "
        console.log('loaded');
        return serves(async (i) => {
            console.log(`call ${i}`);
            await new Promise((done) => setTimeout(done, 5));
            return { value: { i } };
        });";
    let run = "
        const calls = Array.from({ length: 20 }, (_, i) => go(i));
        for (const [i, { value, printed }] of (await Promise.all(calls)).entries()) {
            if (value.i !== i) throw new Error(`call ${i}`);
            if (JSON.stringify(printed) !== `[{\"message\":false,\"text\":\"call ${i}\\\\n\"}]`) throw new Error(JSON.stringify(printed));
        }
        host.stdout('done');";
    assert_eq!(output("calls", serve, run), "done");
}

/// After an error, and after `last`, the next call gets a new isolate.
#[test]
fn an_isolate_that_ended_gets_a_new_one() {
    let serve = "
        let calls = 0;
        return serves((what) => {
            calls += 1;
            if (what === 'throw') throw new Error('no');
            return { value: calls, last: what === 'last' };
        });";
    let run = "
        const all = [];
        for (const what of ['a', 'b', 'throw', 'a', 'last', 'a'])
            all.push(await go(what).then(({ value }) => value, (error) => error.message.split('\\n')[0]));
        host.stdout(all.join());";
    // One call at a time needs one isolate.
    assert_eq!(output("ended", serve, run), "1,2,Error: no,1,2,1");
}

#[test]
fn an_isolate_that_does_not_start_is_an_error_of_the_call() {
    let error = "await go(1).catch((error) => host.stdout(error.message.split('\\n')[0]));";
    assert_eq!(output("start", "throw new Error('no start')", error), "Error: no start");
    assert_eq!(output("start", "return 1", error), "serve of main.js gave no function");
    let none = format!(
        "{STEPS}
        export const provided = {{}};
        export const run = (_, host) => goes(opened(host))(1).catch((error) => {{ host.stdout(error.message); return 0; }});"
    );
    let (_, none) = ran("start", &none, &[]).expect("the run ends");
    assert_eq!(none.stdout.take(), "the program exports no function serve");
}

/// The end of the run ends each isolate, whatever it does.
#[test]
fn the_isolates_end_with_the_run() {
    let start = Instant::now();
    let endless = "return () => { for (;;); }";
    assert_eq!(output("endless", endless, "void go(1); void go(2); host.stdout('end');"), "end");
    let failed = run("endless", endless, "void go(1); void go(2); throw new Error('stop')");
    assert!(matches!(failed, Err(RunError::Code(error)) if error.starts_with("Error: stop")));
    assert!(start.elapsed() < Duration::from_secs(5));
}

/// An isolate whose JavaScript heap is full ends the run.
#[test]
fn a_full_heap_ends_all_the_isolates() {
    let full = "return () => { const all = []; for (;;) all.push({ all }); }";
    let ran = run("full", full, "await go(1).catch(() => host.stdout('caught'));");
    assert!(matches!(ran, Err(RunError::Memory(_))), "{ran:?}");
}

/// An isolate reads the files of the run, and changes nothing.
#[test]
fn an_isolate_has_no_more_than_the_run() {
    let folder = std::env::temp_dir().join(format!("aula-isolates-{}", std::process::id()));
    fs::create_dir_all(&folder).expect("a folder");
    fs::write(folder.join("a.txt"), "in").expect("a file");
    let main = format!(
        "{STEPS}
         export const provided = {{}};
         const text = (error) => `${{error.code ?? ''}} ${{error.cause?.message ?? error.message}}`.trim();
         const tried = async (f) => {{ try {{ return String(await f()); }} catch (error) {{ return text(error); }} }};
         export const serve = (host) => serves(async () => ({{ value: [
             await tried(() => new TextDecoder().decode(host.fs.readFile('{0}/a.txt'))),
             await tried(() => host.fs.readFile('/etc/passwd')),
             await tried(() => host.install('{0}', false)),
             await tried(() => host.fetch('https://example.com/', {{ method: 'GET', headers: {{}} }})),
             await tried(() => host.fs.writeFile('{0}/a.txt', new Uint8Array(1))),
             await tried(() => host.fs.mkdir('{0}/new')),
             'checks' in host || 'open' in host.project,
             Object.getOwnPropertyNames(globalThis).includes('host'),
         ] }}));
         export async function run(command, host) {{
             const {{ value }} = await goes(opened(host))(null);
             host.stdout(value.join('|'));
             return 0;
         }}",
        folder.display()
    );
    let ran = ran("files", &main, &[&folder]);
    let (_, output) = ran.expect("the run ends");
    fs::remove_dir_all(&folder).expect("the folder goes");
    let refused = "only the first isolate of a run does this";
    let output = output.stdout.take();
    let parts: Vec<&str> = output.split('|').collect();
    assert_eq!(parts[0], "in");
    assert!(parts[1].starts_with("EACCES"), "{output}");
    assert!(parts[2].starts_with("EACCES"), "{output}");
    for part in [3, 4, 5] {
        assert_eq!(parts[part], refused, "{output}");
    }
    assert_eq!(parts[6..], ["false", "false"], "{output}");
}

/// The sentences that run at the same time follow the cores and the free memory. Another isolate runs one.
#[test]
fn the_voice_has_the_threads_that_the_memory_holds() {
    let main = format!(
        "{STEPS}
        export const provided = {{}};
        export const serve = (host) => serves(() => ({{ value: host.voice.atOnce }}));
        export async function run(command, host) {{
            const {{ value }} = await goes(opened(host))(null);
            host.stdout([host.voice.atOnce, value].join());
            return 0;
        }}"
    );
    let at_once = |cores: u32, free: u64| {
        let modules = [("main.js".to_owned(), main.clone().into())].into();
        let (mut host, output) = host_in("threads", &[]);
        host.cores = cores;
        host.free = Arc::new(move || free);
        let ran = program(&modules).run(&support::command(), host);
        assert_eq!(ran, Ok(0));
        output.stdout.take()
    };
    assert_eq!(at_once(64, 4 << 30), "12,1");
    assert_eq!(at_once(4, 4 << 30), "4,1");
    assert_eq!(at_once(64, 512 << 20), "1,1");
}

/// The most time of a step in the two tests of it.
const STEP: Duration = Duration::from_millis(500);

/// The modules of a run that gives `task`, a function, one call.
fn one_step(task: &str) -> BTreeMap<String, Module> {
    let main = format!(
        "{STEPS}
         export const provided = {{}};
         export const serve = (host) => serves({task});
         export async function run(command, host) {{
             const {{ value }} = await goes(opened(host))(null);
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
        let program = Program { kept: Arc::clone(&kept), step: STEP, ..program(&modules) };
        program.run(&support::command(), host_in("step", &[]).0)
    };
    assert_eq!(ran("() => { for (;;); }"), Err(RunError::Step(STEP)));
    // A module that the code of the run loads, as a chapter: the first isolate runs it.
    let folder = Path::new(env!("CARGO_TARGET_TMPDIR")).join("endless");
    fs::create_dir_all(&folder).expect("the folder is made");
    for (name, text) in project::PROJECT.into_iter().chain([("index.ts", "for (;;) {}\n")]) {
        fs::write(folder.join(name), text).expect("the file is written");
    }
    let chapter = format!(
        "export const provided = {{}};
        export async function run(command, host) {{
            host.project.open({folder:?}, 'mix');
            await host.project.load();
            return 0;
        }}"
    );
    let modules = [("main.js".to_owned(), chapter.into())].into();
    let program = Program { step: STEP, ..program(&modules) };
    let ended = program.run(&support::command(), host(folders(&[&folder])).0);
    assert_eq!(ended, Err(RunError::Step(STEP)));
    assert_eq!(ran("() => ({ value: 7 })"), Ok(7));
}

/// The job of the step ends after the most time of a step.
#[test]
fn a_step_that_waits_for_a_job_is_not_a_loop() {
    let project = opened::folder("job");
    let scene = project.join("scene");
    fs::write(&scene, "").expect("the file is written");
    let modules = one_step(&format!(
        "() => host.draw.firstFrame({scene:?}).then(() => ({{ value: 1 }}), () => ({{ value: 2 }}))"
    ));
    let (send, held) = channel();
    let job = thread::spawn(move || {
        thread::sleep(STEP * 2);
        send.send(()).expect("the job waits");
    });
    let program = Program { step: STEP, ..program(&modules) };
    // The empty file is no scene.
    let held = Mutex::new(held);
    let read = move |path: &Path| {
        if path.ends_with("scene") {
            let held = held.lock().expect("no panic");
            held.recv_timeout(Duration::from_secs(5)).expect("the test sends");
        }
    };
    let (mut host, _) = host(Seen { files: folders(&[&project]), read });
    host.cwd = project.display().to_string();
    assert_eq!(program.run(&support::command(), host), Ok(2));
    job.join().expect("no panic");
}

/// The memory is free when the run gives its calls, and it is not when the threads start their isolates: one isolate does
/// all the calls.
#[test]
fn with_little_free_memory_one_isolate_does_all_the_calls() {
    let main = format!(
        "{STEPS}
        export const provided = {{}};
        let calls = 0;
        export const serve = () => serves(async () => {{
            await new Promise((done) => setTimeout(done, 5));
            return {{ value: ++calls }};
        }});
        export async function run(command, host) {{
            const all = await Promise.all([1, 2, 3, 4].map(goes(opened(host))));
            host.stdout(all.map(({{ value }}) => value).sort().join());
            return 0;
        }}"
    );
    let modules = [("main.js".to_owned(), main.into())].into();
    let (mut host, output) = host_in("memory", &[]);
    let run = thread::current().id();
    host.free = Arc::new(move || if thread::current().id() == run { 5 << 32 } else { 0 });
    assert_eq!(program(&modules).run(&support::command(), host), Ok(0));
    assert_eq!(output.stdout.take(), "1,2,3,4");
}
