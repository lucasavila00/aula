//! The other isolates of a run: what they do at the same time, how they end, and what they cannot do.

#[path = "support/opened.rs"]
mod opened;
#[path = "support/project.rs"]
mod project;
#[path = "support/steps.rs"]
mod steps;
mod support;

use std::collections::BTreeMap;
use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, Instant};
use std::{fs, thread};

use aula_command::{Command, CommandName};
use aula_runtime::{Kept, Program, RunError};
use opened::host_in;
use steps::modules;
use support::{Output, program};

/// Checks the project `name`, whose code is `main` after that of the steps.
fn ran(name: &str, main: &str) -> Result<(i32, Output), RunError> {
    let modules = modules(main);
    let (host, output) = host_in(name, &[]);
    program(&modules).run(&Command::new(CommandName::Check), host).map(|code| (code, output))
}

/// The values that the steps of the chapters gave (`steps`), in the order of the videos.
fn values(output: &str) -> Vec<serde_json::Value> {
    let error = |line: &str| {
        let value = line.split_once("error[step]: ")?.1;
        Some(serde_json::from_str(value).expect("the value is JSON"))
    };
    output.lines().filter_map(error).collect()
}

/// Each result is that of its step, and the output of the code is in the order of the videos.
#[test]
fn isolates_do_the_steps_of_a_run() {
    let main = "
        const ids = Array.from({ length: 20 }, (_, i) => `v${i}`);
        export const serve = () => steps(ids, async (id) => {
            console.log(`step ${id}`);
            await new Promise((done) => setTimeout(done, 5));
            return { value: id };
        });";
    let (code, output) = ran("calls", main).expect("the run ends");
    let output = output.stdout.take();
    let ids: Vec<String> = (0..20).map(|i| format!("v{i}")).collect();
    assert_eq!((code, values(&output)), (1, ids.iter().map(|id| id.as_str().into()).collect()));
    let printed: Vec<_> = output.lines().filter_map(|line| line.strip_prefix("step ")).collect();
    assert_eq!(printed, ids);
}

/// After an error, and after `last`, the next step gets a new isolate.
#[test]
fn an_isolate_that_ended_gets_a_new_one() {
    let main = "
        const isolate = Math.random();
        const ids = Array.from({ length: 12 }, (_, i) => `v${i}`);
        let count = 0;
        export const serve = () => steps(ids, (id) => {
            count += 1;
            const at = Number(id.slice(1)) % 3;
            const value = { isolate, count, ends: at !== 0 };
            if (at === 1) throw new Error('error[step]: ' + JSON.stringify(value));
            return { value, last: at === 2 };
        });";
    let (_, output) = ran("ended", main).expect("the run ends");
    let mut isolates: BTreeMap<String, Vec<(u64, bool)>> = BTreeMap::new();
    let values = values(&output.stdout.take());
    assert_eq!(values.len(), 12, "{values:?}");
    for value in values {
        let of = isolates.entry(value["isolate"].to_string()).or_default();
        of.push((value["count"].as_u64().expect("a number"), value["ends"] == true));
    }
    for (isolate, mut steps) in isolates {
        steps.sort_unstable();
        let last = steps.pop().expect("a step").0;
        assert_eq!(last as usize, steps.len() + 1, "{isolate} did each of its steps");
        assert!(steps.iter().all(|(_, ends)| !ends), "{isolate}: {steps:?}");
    }
}

#[test]
fn a_program_with_no_steps_is_an_error_of_the_run() {
    for (main, expected) in [
        ("export const serve = () => { throw new Error('no start'); };", "Error: no start"),
        ("export const serve = () => 1;", "serve gave no function"),
        ("", "the program exports no function serve"),
    ] {
        let Err(RunError::Code(error)) = ran("start", main) else { panic!("no error") };
        assert_eq!(error.lines().next(), Some(expected));
    }
}

/// An isolate whose JavaScript heap is full ends the run, whatever the other isolates do.
#[test]
fn a_full_heap_ends_all_the_isolates() {
    let start = Instant::now();
    let main = "export const serve = () => steps(['endless', 'full'], (id) => {
        if (id === 'endless') for (;;);
        const all = [];
        for (;;) all.push({ all });
    });";
    let ran = ran("full", main);
    assert!(matches!(ran, Err(RunError::Memory(_))), "{ran:?}");
    assert!(start.elapsed() < Duration::from_secs(5));
}

/// The names of the global object for a project: ES2024 with no shared memory, `Intl` and `console`.
const GLOBALS: &str = "AggregateError Array ArrayBuffer BigInt BigInt64Array BigUint64Array Boolean DataView Date Error \
    EvalError FinalizationRegistry Float32Array Float64Array Function Infinity Int16Array Int32Array Int8Array Intl JSON Map \
    Math NaN Number Object Promise Proxy RangeError ReferenceError Reflect RegExp Set String Symbol SyntaxError TypeError \
    URIError Uint16Array Uint32Array Uint8Array Uint8ClampedArray WeakMap WeakRef WeakSet console decodeURI \
    decodeURIComponent encodeURI encodeURIComponent escape eval globalThis isFinite isNaN parseFloat parseInt undefined \
    unescape";

/// All that the code of a project can call, in the first isolate and in the other ones.
#[test]
fn an_isolate_has_only_the_functions_of_the_project() {
    let main = "export const serve = async (declared, host) => {
            const names = (await host.project.load()).default;
            const all = () => [Object.getOwnPropertyNames(host), Object.getOwnPropertyNames(host.project), names()]
                .map((names) => names.sort().join(' '));
            const list = () => left(JSON.stringify(all()));
            return steps(['other'], () => ({ value: all() }), FIRST);
        };";
    for first in ["{}", "{ list }"] {
        let modules = modules(&main.replace("FIRST", first));
        let (host, output) = host_in("functions", &[]);
        let index = "export default () => Object.getOwnPropertyNames(globalThis);\n";
        fs::write(Path::new(&host.cwd).join("index.ts"), index).expect("the file is written");
        let ran = program(&modules).run(&Command::new(CommandName::Check), host);
        ran.expect("the run ends");
        let output = output.stdout.take() + &output.stderr.take();
        let expected = serde_json::json!([[
            "highlight project wasm",
            "exists load mediaSize name place readMedia",
            GLOBALS,
        ]]);
        assert_eq!(serde_json::Value::from(values(&output)), expected, "{first}");
    }
}

/// The step of one run ends with its time. The next run has the place of it.
#[test]
fn a_step_with_no_end_ends_its_run() {
    const STEP: Duration = Duration::from_millis(500);
    let kept = Arc::new(Kept::new(1));
    let ran = |main: &str| {
        let modules = modules(main);
        let program = Program { kept: Arc::clone(&kept), step: STEP, ..program(&modules) };
        let (host, output) = host_in("step", &[]);
        program.run(&Command::new(CommandName::Check), host).map(|_| values(&output.stdout.take()))
    };
    let chapter = "export const serve = () => steps(['v'], () => { for (;;); });";
    assert_eq!(ran(chapter), Err(RunError::Step(STEP)));
    let list = "export const serve = () => steps(['v'], null, { list: () => { for (;;); } });";
    assert_eq!(ran(list), Err(RunError::Step(STEP)));
    let ends = "export const serve = () => steps(['v'], () => ({ value: 7 }));";
    assert_eq!(ran(ends), Ok(vec![7.into()]));
}

/// The memory is free when the run gives its steps, and it is not when the threads start their isolates: one isolate does
/// all the steps.
#[test]
fn with_little_free_memory_one_isolate_does_all_the_steps() {
    let modules = modules(
        "let count = 0;
        export const serve = () => steps(['a', 'b', 'c', 'd'], async () => {
            await new Promise((done) => setTimeout(done, 5));
            return { value: ++count };
        });",
    );
    let (mut host, output) = host_in("memory", &[]);
    let run = thread::current().id();
    host.free = Arc::new(move || if thread::current().id() == run { 5 << 32 } else { 0 });
    assert_eq!(program(&modules).run(&Command::new(CommandName::Check), host), Ok(1));
    let mut counts = values(&output.stdout.take());
    counts.sort_by_key(serde_json::Value::as_u64);
    assert_eq!(counts, [1, 2, 3, 4]);
}
