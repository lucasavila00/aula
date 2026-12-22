//! What code in the isolate can do, and what it cannot.

use std::cell::RefCell;
use std::collections::BTreeMap;
use std::rc::Rc;
use std::time::{Duration, Instant};

use aula_build::{Build, BuildError, Files};

const MEMORY: usize = 256 << 20;
const TIME: Duration = Duration::from_secs(10);

/// The modules `main.js`, with the source `main`, and `more`.
fn run_with(
    main: &str,
    more: &[(&str, &str)],
    memory: usize,
    time: Duration,
) -> Result<Files, BuildError> {
    let modules: BTreeMap<String, String> = more
        .iter()
        .chain(&[("main.js", main)])
        .map(|(name, source)| ((*name).to_owned(), (*source).to_owned()))
        .collect();
    let build = Build { modules: &modules, entry: "main.js", function: "build", memory, time };
    build.run(Files::new(), |_| ())
}

/// Runs `body` as the body of `build`: the text that it returns.
fn text(body: &str) -> Result<String, BuildError> {
    let main = format!(
        "export async function build() {{
            const text = await (async () => {{ {body} }})();
            return new Map([['text', new TextEncoder().encode(String(text))]]);
        }}"
    );
    run_with(&main, &[], MEMORY, TIME)
        .map(|files| String::from_utf8(files["text"].clone()).expect("UTF-8"))
}

/// The message of the error of `result`, with no stack.
fn message(result: Result<impl std::fmt::Debug, BuildError>) -> String {
    let error = result.expect_err("the build fails").to_string();
    error.lines().next().unwrap_or_default().to_owned()
}

/// The host runs a build.
fn the_host_continues() {
    assert_eq!(text("return 1 + 1").as_deref(), Ok("2"));
}

#[test]
fn code_has_no_way_out() {
    // Every global that is not of JavaScript itself.
    let own = "
        const js = /^(Array|ArrayBuffer|Boolean|DataView|Date|Error|Function|Infinity|JSON|Map|Math|NaN|Number|Object|Promise|Proxy|Reflect|RegExp|Set|String|Symbol|WeakMap|WeakRef|WeakSet|undefined|globalThis|eval|parse(Int|Float)|isNaN|isFinite|escape|unescape|(en|de)codeURI(Component)?|BigInt|Atomics|SharedArrayBuffer|FinalizationRegistry|Intl|Iterator|Temporal|WebAssembly|(Async|Suppressed)?DisposableStack|.*Array|.*Error)$/;
        return Object.getOwnPropertyNames(globalThis).filter((name) => !js.test(name)).sort().join()";
    assert_eq!(
        text(own).as_deref(),
        Ok(
            "TextDecoder,TextEncoder,URL,clearTimeout,console,crypto,performance,queueMicrotask,setTimeout"
        )
    );
}

#[test]
fn an_import_finds_only_the_modules_of_the_build() {
    for (what, name, url) in [
        ("a file", "/etc/passwd", "file:///etc/passwd"),
        ("a file", "file:///etc/passwd", "file:///etc/passwd"),
        ("the files", "node:fs", "node:fs"),
        ("the files", "fs", "fs"),
        ("a connection", "node:net", "node:net"),
        ("a connection", "https://example.com/a.js", "https://example.com/a.js"),
        ("a process", "node:child_process", "node:child_process"),
    ] {
        let expected =
            format!("Error: the build has no module {url}, which file:///main.js imports");
        let dynamic = text(&format!("return import({name:?})"));
        assert_eq!(message(dynamic), expected, "{what}");
        let fixed = format!("import {name:?}; export const build = () => new Map()");
        assert_eq!(message(run_with(&fixed, &[], MEMORY, TIME)), expected, "{what}");
    }
}

#[test]
fn modules_import_each_other() {
    let main = "
        import { a } from './lib/a.js';
        import { b } from 'file:///b.js';
        const own = import('./main.js');
        export const build = async () => {
            const lazy = await import('./lib/lazy.js');
            const self = await own;
            return new Map([[[a, b, lazy.default, self === await import('./main.js'), import.meta.url].join(), new Uint8Array()]]);
        }";
    let more = [
        ("lib/a.js", "import { up } from '../up.js'; export const a = 'a' + up;"),
        ("up.js", "export { a as again } from './lib/a.js'; export const up = 1;"),
        ("b.js", "export const b = await Promise.resolve('b');"),
        ("lib/lazy.js", "export default import.meta.url"),
    ];
    let files = run_with(main, &more, MEMORY, TIME).expect("the build passes");
    let names: Vec<_> = files.keys().map(String::as_str).collect();
    assert_eq!(names, ["a1,b,file:///lib/lazy.js,true,file:///main.js"]);
}

#[test]
fn a_build_runs_the_modules_that_it_makes() {
    let main = "
        export const count = { value: 0 };
        const texts = {
            'file:///made/entry.js': `
                import { double } from './lib/double.js';
                import { name } from 'made:@a/b';
                import { count } from 'file:///main.js';
                count.value += double(2);
                export const run = async () => {
                    const lazy = await import('./lib/lazy.js');
                    return [name, lazy.value, import.meta.url].join();
                };
                export const missing = () => import('./missing.js');
                export const file = () => import('/etc/passwd');`,
            'file:///made/lib/double.js': 'export const double = (x) => 2 * x;',
            'file:///made/lib/lazy.js': `import { double } from './double.js'; export const value = double(21);`,
            'made:@a/b': `export const name = 'b';`,
            'file:///made/fixed.js': `import './missing.js';`,
            'file:///made/throws.js': `throw new Error('ran');`,
            'file:///made/wrong.js': `export const = 1;`,
        };
        const asked = [];
        const source = (url) => { asked.push(url); return texts[url]; };
        const failure = (promise) => promise.then(() => 'no error', (error) => String(error));
        export const build = async (files, { importModule }) => {
            const made = await importModule('file:///made/entry.js', source);
            const again = await importModule('file:///made/entry.js', source);
            const text = [
                await made.run(), await made.run(), count.value, made === again,
                asked.length === new Set(asked).size,
                await failure(made.missing()), await failure(made.file()),
                await failure(importModule('file:///made/fixed.js', source)),
                await failure(importModule('file:///made/throws.js', source)),
                await failure(importModule('file:///made/throws.js', source)),
                await failure(importModule('file:///made/wrong.js', source)),
                await failure(importModule('file:///made/thrown.js', () => { throw new Error('mine'); })),
            ];
            return new Map([[text.join('\\n'), new Uint8Array()]]);
        }";
    let files = run_with(main, &[], MEMORY, TIME).expect("the build passes");
    let lines: Vec<_> = files.keys().flat_map(|name| name.lines()).collect();
    assert_eq!(
        lines,
        [
            "b,42,file:///made/entry.js",
            "b,42,file:///made/entry.js",
            "4",
            "true",
            "true",
            "Error: the build has no module file:///made/missing.js, which file:///made/entry.js imports",
            "Error: the build has no module file:///etc/passwd, which file:///made/entry.js imports",
            "Error: the build has no module file:///made/missing.js, which file:///made/fixed.js imports",
            "Error: ran",
            "Error: ran",
            "SyntaxError: Unexpected token '='",
            "Error: mine",
        ]
    );
}

#[test]
fn a_run_over_its_memory_fails_and_the_host_continues() {
    for (what, body) in [
        ("the heap", "const all = []; for (;;) all.push({ all: [1, 2, 3] })"),
        ("one large array", "return new Array(1e8).fill(0).length"),
        ("large arrays", "const all = []; for (;;) all.push(new Array(1e6).fill(all.length))"),
        ("texts", "const all = []; for (;;) all.push('é'.repeat(1e6) + all.length)"),
        ("buffers", "const all = []; for (;;) all.push(new Uint8Array(1e6).fill(1))"),
        (
            "encoded texts",
            "const all = []; const t = 'a'.repeat(1e6); for (;;) all.push(new TextEncoder().encode(t))",
        ),
        (
            "a WebAssembly memory",
            "const memory = new WebAssembly.Memory({ initial: 1 }); for (;;) { const old = memory.grow(16); new Uint8Array(memory.buffer, old * 65536).fill(1) }",
        ),
        (
            "caught",
            "for (;;) try { const all = []; for (;;) all.push(new Array(1e5).fill(0)) } catch {}",
        ),
        ("promises", "const all = []; for (;;) { all.push(new Uint8Array(1e5)); await null }"),
    ] {
        assert_eq!(text(body), Err(BuildError::Memory(MEMORY)), "{what}");
        the_host_continues();
    }
}

#[test]
fn garbage_is_not_over_the_memory() {
    let body =
        "for (let i = 0; i < 100; i++) new WebAssembly.Memory({ initial: 1000 }).grow(1); return 1";
    assert_eq!(text(body).as_deref(), Ok("1"));
    let body = "let sum = 0; for (let i = 0; i < 2000; i++) sum += new Uint8Array(1e6).fill(1)[i]; return sum";
    assert_eq!(text(body).as_deref(), Ok("2000"));
}

#[test]
fn a_run_over_its_time_fails_and_the_host_continues() {
    let time = Duration::from_millis(300);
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
        let main = format!("export async function build() {{ {body} }}");
        assert_eq!(run_with(&main, &[], MEMORY, time), Err(BuildError::Time(time)), "{what}");
        assert!(start.elapsed() < Duration::from_secs(5), "{what}");
        the_host_continues();
    }
}

#[test]
fn an_error_ends_the_build() {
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
        ("await new Promise(() => {})", "the build waits for a promise that nothing settles"),
        ("return new Function('return (')", "SyntaxError: Unexpected token '}'"),
        ("const f = () => f(); f()", "RangeError: Maximum call stack size exceeded"),
    ] {
        assert_eq!(message(text(body)), expected, "{body}");
    }
    let handled = "const p = Promise.reject(1); try { await p } catch (e) { return e }";
    assert_eq!(text(handled).as_deref(), Ok("1"));
    let nothing = run_with("export const build = () => 1", &[], MEMORY, TIME);
    assert_eq!(message(nothing), "build of main.js gave no Map of Uint8Array by path");
    let none = run_with("export const other = 1", &[], MEMORY, TIME);
    assert_eq!(message(none), "main.js exports no function build");
}

#[test]
fn the_web_functions_are_those_of_the_web() {
    for (body, expected) in [
        (
            "return new TextDecoder().decode(new Uint8Array([0xEF, 0xBB, 0xBF, 104, 0xC3, 0xA9, 0xFF]))",
            "hé\u{FFFD}",
        ),
        (
            "return new TextDecoder('utf-16').decode(new Uint8Array([0xFF, 0xFE, 0xE9, 0, 0x3D, 0xD8, 0, 0xDE, 0x3D, 0xD8]))",
            "é😀\u{FFFD}",
        ),
        (
            "try { new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array([0xFF])) } catch (e) { return e.name }",
            "TypeError",
        ),
        ("return new TextDecoder().decode(new Uint8Array(100).fill(97).subarray(98))", "aa"),
        (
            "const to = new Uint8Array(6); const n = new TextEncoder().encodeInto('aé😀', to.subarray(1)); return [n.read, n.written, ...to]",
            "2,3,0,97,195,169,0,0",
        ),
        ("return new TextEncoder().encode('é\\ud800')", "195,169,239,191,189"),
        (
            "const u = new URL('../b.wasm?x#y', 'file:///a/c/d.js'); return [u.href, u.pathname, u.search, String(u)]",
            "file:///a/b.wasm?x#y,/a/b.wasm,?x,file:///a/b.wasm?x#y",
        ),
        ("try { new URL('b') } catch (e) { return String(e) }", "TypeError: Invalid URL: b"),
        (
            "const r = crypto.getRandomValues(new Uint32Array(8)); return r.length + ':' + r.some((n) => n > 65535)",
            "8:true",
        ),
        (
            "const at = []; const no = setTimeout(() => at.push('no'), 1); setTimeout((x) => at.push(x), 20, 'b'); setTimeout(() => at.push('a'), 5); clearTimeout(no); await new Promise((d) => setTimeout(d, 30)); return at",
            "a,b",
        ),
        (
            "const start = performance.now(); await new Promise((d) => setTimeout(d, 20)); return performance.now() - start >= 20",
            "true",
        ),
    ] {
        assert_eq!(text(body).as_deref(), Ok(expected), "{body}");
    }
}

#[test]
fn the_texts_of_intl_need_no_file() {
    for (body, expected) in [
        ("return 'é'.normalize('NFD').length", "2"),
        ("return ['b', 'á', 'a'].sort((a, b) => a.localeCompare(b))", "a,á,b"),
        ("return (1234.5).toLocaleString('en-US')", "1,234.5"),
        ("return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC' }).format(0)", "1/1/1970"),
        ("return [...new Intl.Segmenter('en').segment('a😀')].length", "2"),
    ] {
        assert_eq!(text(body).as_deref(), Ok(expected), "{body}");
    }
}

#[test]
fn webassembly_waits_for_a_promise() {
    // (import "m" "f" (func (result i32))) (func (export "g") (result i32) (call 0))
    let body = "
        const bytes = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 127, 2, 7, 1, 1, 109, 1,
            102, 0, 0, 3, 2, 1, 0, 7, 5, 1, 1, 103, 0, 1, 10, 6, 1, 4, 0, 16, 0, 11]);
        const f = new WebAssembly.Suspending(() => new Promise((done) => setTimeout(done, 5, 42)));
        const { instance } = await WebAssembly.instantiate(bytes, { m: { f } });
        return WebAssembly.promising(instance.exports.g)()";
    assert_eq!(text(body).as_deref(), Ok("42"));
}

#[test]
fn the_host_gets_the_lines_of_the_console() {
    let modules = BTreeMap::from([(
        "main.js".to_owned(),
        "export const build = () => {
            console.log('a', 1, { b: [2] }, null, undefined);
            console.error(new Error('no').message);
            return new Map();
        }"
        .to_owned(),
    )]);
    let build = Build {
        modules: &modules,
        entry: "main.js",
        function: "build",
        memory: MEMORY,
        time: TIME,
    };
    let lines = Rc::new(RefCell::new(Vec::new()));
    let log = Rc::clone(&lines);
    build
        .run(Files::new(), move |line| log.borrow_mut().push(line.to_owned()))
        .expect("the build passes");
    assert_eq!(*lines.borrow(), ["a 1 {\"b\":[2]} null undefined", "no"]);
}
