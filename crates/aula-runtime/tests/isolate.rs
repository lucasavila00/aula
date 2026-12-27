//! What code in the isolate can do, and what it cannot.

#[path = "support/empty.rs"]
mod empty;
#[path = "support/runs.rs"]
mod runs;
#[path = "support/stop.rs"]
mod stop;
mod support;

use std::collections::BTreeMap;
use std::time::{Duration, Instant};

use aula_runtime::{Module, RunError, compile};
use empty::{command, no_files};
use runs::{run, run_until, text};

/// The message of the error of `result`, with no stack.
fn message(result: Result<impl std::fmt::Debug, RunError>) -> String {
    let error = result.expect_err("the run fails").to_string();
    error.lines().next().unwrap_or_default().to_owned()
}

/// The host runs other code.
fn the_host_continues() {
    assert_eq!(text("return 1 + 1").as_deref(), Ok("2"));
}

#[test]
fn a_text_does_not_become_code() {
    for make in [
        "eval('1')",
        "new Function('return 1')",
        "(async () => {}).constructor('return 1')",
        "(function* () {}).constructor('yield 1')",
    ] {
        let error = message(text(&format!("return {make}")));
        assert!(error.starts_with("EvalError: "), "{make}: {error}");
    }
}

/// Each way to the time of now and to random numbers.
#[test]
fn the_code_has_no_clock_and_no_random_numbers() {
    let no_numbers = "Error: a video has no random numbers: each build must give the same video. Write the numbers, or use \
        m.randomColor(), m.RandomColorGenerator(7) or group.shuffle()";
    let no_clock = "Error: a video has no clock: each build must give the same video. Write the date: \
        new Date(\"2026-01-31\")";
    for (code, expected) in [
        ("Math.random()", no_numbers),
        ("Date.now()", no_clock),
        ("Date()", no_clock),
        ("Date(2026, 0, 31)", no_clock),
        ("new Date()", no_clock),
        ("new Date(...[])", no_clock),
        ("new (Object.getPrototypeOf(new Date(0)).constructor)()", no_clock),
        ("new Date(0).constructor.now()", no_clock),
        ("Reflect.construct(Date, [])", no_clock),
        ("Reflect.construct(Date, [], Object)", no_clock),
        ("Reflect.apply(Date, null, [])", no_clock),
        ("new (class extends Date {})()", no_clock),
        ("new (class extends Date { constructor() { super(); } })()", no_clock),
        ("new (Date.bind(null))()", no_clock),
        ("new Intl.DateTimeFormat().format()", no_clock),
        ("Intl.DateTimeFormat('pt-BR').format(undefined)", no_clock),
        ("[undefined].map(new Intl.DateTimeFormat().format)", no_clock),
        ("new Intl.DateTimeFormat().formatToParts()", no_clock),
        ("new Intl.DateTimeFormat().formatRange()", "TypeError: Invalid time value"),
        ("new Intl.DateTimeFormat().formatRangeToParts()", "TypeError: Invalid time value"),
        ("Temporal.Now.instant()", "ReferenceError: Temporal is not defined"),
    ] {
        let error = text(&format!("return {code}")).expect_err(code).to_string();
        assert_eq!(error.lines().next(), Some(expected), "{code}");
        assert!(error.contains("file:///main.js:1:"), "{code}: {error}");
    }
}

/// A date that the code gives works.
#[test]
fn a_written_date_works() {
    for (code, expected) in [
        ("new Date('2026-01-31').toISOString()", "2026-01-31T00:00:00.000Z"),
        ("new Date(2026, 0, 31).getDate()", "31"),
        ("new Date(new Date(5)).getTime()", "5"),
        ("new Date(undefined).getTime()", "NaN"),
        ("Date.UTC(2026, 0, 31)", "1769817600000"),
        ("Date.parse('2026-01-31')", "1769817600000"),
        ("[Date.name, Date.length, typeof Date]", "Date,7,function"),
        ("new Date(0) instanceof Date", "true"),
        ("new Date(0).constructor === Date", "true"),
        ("Object.prototype.toString.call(new Date(0))", "[object Date]"),
        (
            "new (class A extends Date { year() { return this.getFullYear(); } })(4e7).year()",
            "1970",
        ),
        ("Reflect.construct(Date, [0]).getTime()", "0"),
        ("new Date('2026-01-31T12:00Z').toLocaleDateString('pt-BR')", "31/01/2026"),
        ("new Intl.DateTimeFormat('en-US').format(4e7)", "1/1/1970"),
        ("[new Date(4e7)].map(new Intl.DateTimeFormat('en-US').format)", "1/1/1970"),
        ("new Intl.DateTimeFormat('en-US').formatToParts(new Date(4e7))[4].value", "1970"),
        ("new Intl.DateTimeFormat('en-US').formatRange(4e7, 1e9)", "1/1/1970 – 1/12/1970"),
    ] {
        assert_eq!(text(&format!("return {code}")).as_deref(), Ok(expected), "{code}");
    }
}

#[test]
fn a_printed_text_has_no_control_characters_and_a_limit() {
    let output =
        run("console.log('a\\u001b[31m\\tb\\r\\n', '\\u009bc'); console.error('\\u0007d');")
            .expect("the run ends");
    assert_eq!(output.stdout.take(), "a\\u{1b}[31m\tb\\r\n \\u{9b}c\n");
    let messages = output.stderr.take();
    assert!(messages.starts_with("\\u{7}d\n"), "{messages}");
    let thrown = text("throw new Error('no\\u001b[2J')").expect_err("the run fails").to_string();
    assert!(thrown.starts_with("Error: no\\u{1b}[2J\n"), "{thrown}");

    let error = run("for (;;) console.log('a'.repeat(1e6));").expect_err("the run ends");
    assert_eq!(error, RunError::Printed(16 << 20));
    assert!(error.to_string().contains("more than 16 MB"), "{error}");
}

#[test]
fn an_import_finds_only_the_modules_of_the_program() {
    for (what, name, url) in [
        ("a file", "/etc/passwd", "file:///etc/passwd"),
        ("a file", "file:///etc/passwd", "file:///etc/passwd"),
        ("the files", "node:fs", "node:fs"),
        ("the files", "fs", "fs"),
        ("a connection", "node:net", "node:net"),
        ("a connection", "https://example.com/a.js", "https://example.com/a.js"),
        ("a process", "node:child_process", "node:child_process"),
    ] {
        let expected = format!("Error: there is no module {url}, which file:///main.js imports");
        let dynamic = text(&format!("return import({name:?})"));
        assert_eq!(message(dynamic), expected, "{what}");
        assert_eq!(message(run(&format!("import {name:?};"))), expected, "{what}");
    }
}

#[test]
fn a_module_runs_from_its_compiled_code_and_v8_refuses_the_code_of_another_text() {
    let run = |text: &'static str, code: Vec<u8>| {
        let module = Module { text: text.into(), code: Some(code.into()) };
        let modules = BTreeMap::from([("main.js".to_owned(), module)]);
        let (host, output) = support::host(no_files());
        support::program(&modules).run(&command(), host).map(|_| output.stdout.take())
    };
    let main = "console.log(new Error().stack);";
    let code = compile(main).expect("the text is right");
    let stack = run(main, code).expect("V8 takes the code");
    assert!(stack.contains("file:///main.js:1:"), "{stack}");
    // V8 reads a text of ASCII in place, and copies this one.
    let accents = "console.log('é → 🎬');";
    let code = compile(accents).expect("the text is right");
    assert_eq!(run(accents, code).as_deref(), Ok("é → 🎬\n"));
    let code = compile(main).expect("the text is right");
    let other = "console.log('other');";
    assert_eq!(message(run(other, code)), "Error: V8 refuses the compiled code of file:///main.js");
}

#[test]
fn a_run_with_a_full_heap_fails_and_the_host_continues() {
    for (what, body) in [
        ("the heap", "const all = []; for (;;) all.push({ all: [1, 2, 3] })"),
        ("one large array", "return new Array(1e8).fill(0).length"),
        ("large arrays", "const all = []; for (;;) all.push(new Array(1e6).fill(all.length))"),
        ("texts", "const all = []; for (;;) all.push('é'.repeat(1e6) + all.length)"),
        (
            "caught",
            "for (;;) try { const all = []; for (;;) all.push(new Array(1e5).fill(0)) } catch {}",
        ),
    ] {
        let full = text(body);
        assert!(matches!(full, Err(RunError::Memory(_))), "{what}: {full:?}");
        the_host_continues();
    }
}

#[test]
fn only_the_heap_has_a_limit() {
    assert_eq!(text("return new Uint8Array(1e9).fill(1)[9]").as_deref(), Ok("1"));
    let waits = "await new Promise((done) => setTimeout(done, 50)); return 0";
    assert_eq!(text(waits).as_deref(), Ok("0"));
    // The end of an asynchronous compilation is a task of V8: the run waits for it with no deadline.
    let main = "const own = WebAssembly;
        await own.compile(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]));
        console.log('compiled');";
    assert_eq!(run(main).expect("the run ends").stdout.take(), "compiled\n");
}

#[test]
fn a_stop_ends_each_code_and_the_host_continues() {
    for (what, body) in [
        ("a loop", "for (;;);"),
        ("caught", "for (;;) try { for (;;); } catch {} finally { for (;;); }"),
        ("promises", "for (;;) await null"),
        ("a timer", "await new Promise((done) => setTimeout(done, 1e6))"),
        ("timers", "for (;;) await new Promise((done) => setTimeout(done))"),
        (
            "code that a function of the host calls",
            "console.log(new Proxy({}, { get() { for (;;); } }))",
        ),
        ("a pattern", "return /(a+)+b/.test('a'.repeat(100))"),
    ] {
        let start = Instant::now();
        let stop = stop::stop_after(Duration::from_millis(300));
        let ran = run_until(stop, &format!("await (async () => {{ {body} }})();"));
        assert_eq!(ran.expect_err("the run stops"), RunError::Stopped, "{what}");
        assert!(start.elapsed() < Duration::from_secs(5), "{what}");
        the_host_continues();
    }
}

#[test]
fn an_error_ends_the_run() {
    for (body, expected) in [
        ("throw new TypeError('no')", "TypeError: no"),
        ("throw 'text'", "text"),
        (
            "setTimeout(() => { throw new Error('late') }); await new Promise(() => {})",
            "Error: late",
        ),
        (
            "queueMicrotask(() => { throw new Error('micro') }); await new Promise(() => {})",
            "Error: micro",
        ),
        ("Promise.reject(new Error('lost')); await new Promise(() => {})", "Error: lost"),
        ("await new Promise(() => {})", "the run waits for a promise that nothing settles"),
        ("const f = () => f(); f()", "RangeError: Maximum call stack size exceeded"),
    ] {
        assert_eq!(message(text(body)), expected, "{body}");
    }
    let handled = "const p = Promise.reject(1); try { await p } catch (e) { return e }";
    assert_eq!(text(handled).as_deref(), Ok("1"));
}
