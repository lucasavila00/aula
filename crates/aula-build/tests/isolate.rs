//! What code in the isolate can do, and what it cannot.

mod support;

use std::collections::BTreeMap;
use std::fs;
use std::os::unix::fs::symlink;
use std::path::Path;
use std::process::Command;
use std::time::{Duration, Instant};

use aula_build::{Disk, Files, Folders, Limits, Program, RunError};
use aula_mobject::color::WHITE;
use aula_mobject::shapes::square;
use aula_scene::Recording;
use support::{Output, host};

const MEMORY: usize = 256 << 20;
const LIMITS: Limits = Limits::Run { memory: MEMORY, time: Duration::from_secs(10) };

/// Runs the modules `main.js`, with the source `main`, and `more`: the exit code and the output.
fn run_with(
    main: &str,
    more: &[(&str, &str)],
    limits: Limits,
    files: impl Files + 'static,
) -> Result<(i32, Output), RunError> {
    run_with_ffmpeg(None, main, more, limits, files)
}

/// As `run_with`. `ffmpeg` is the program that is ffmpeg.
fn run_with_ffmpeg(
    ffmpeg: Option<&'static str>,
    main: &str,
    more: &[(&str, &str)],
    limits: Limits,
    files: impl Files + 'static,
) -> Result<(i32, Output), RunError> {
    let modules: BTreeMap<String, String> = more
        .iter()
        .chain(&[("main.js", main)])
        .map(|(name, source)| ((*name).to_owned(), (*source).to_owned()))
        .collect();
    let program = Program { modules: &modules, entry: "main.js", limits };
    let (mut host, output) = host(files);
    host.ffmpeg = ffmpeg;
    let args = ["first".to_owned(), "é".to_owned()];
    program.run(&args, host).map(|code| (code, output))
}

fn folders(roots: &[&Path]) -> Folders {
    Folders::open(roots).expect("the folders open")
}

/// Runs `body` as the body of `run`, with the files `files`: the text that it returns.
fn text_in(body: &str, files: impl Files + 'static) -> Result<String, RunError> {
    let main = format!(
        "export async function run(args, host) {{
            host.stdout(String(await (async () => {{ {body} }})()));
            return 0;
        }}"
    );
    run_with(&main, &[], LIMITS, files).map(|(_, output)| output.stdout.take())
}

/// Runs `body` as the body of `run`: the text that it returns.
fn text(body: &str) -> Result<String, RunError> {
    text_in(body, folders(&[]))
}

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
        let fixed = format!("import {name:?}; export const run = () => 0");
        assert_eq!(message(run_with(&fixed, &[], LIMITS, folders(&[]))), expected, "{what}");
    }
}

#[test]
fn modules_import_each_other() {
    let main = "
        import { a } from './lib/a.js';
        import { b } from 'file:///b.js';
        const own = import('./main.js');
        export const run = async (args, host) => {
            const lazy = await import('./lib/lazy.js');
            const self = await own;
            host.stdout([a, b, lazy.default, self === await import('./main.js'), import.meta.url].join());
            return 0;
        }";
    let more = [
        ("lib/a.js", "import { up } from '../up.js'; export const a = 'a' + up;"),
        ("up.js", "export { a as again } from './lib/a.js'; export const up = 1;"),
        ("b.js", "export const b = await Promise.resolve('b');"),
        ("lib/lazy.js", "export default import.meta.url"),
    ];
    let (_, output) = run_with(main, &more, LIMITS, folders(&[])).expect("the run passes");
    assert_eq!(*output.stdout.borrow(), "a1,b,file:///lib/lazy.js,true,file:///main.js");
}

#[test]
fn code_runs_the_modules_that_it_makes() {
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
        export const run = async (args, { importModule, stdout }) => {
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
            stdout(text.join('\\n'));
            return 0;
        }";
    let (_, output) = run_with(main, &[], LIMITS, folders(&[])).expect("the run passes");
    let output = output.stdout.take();
    let lines: Vec<_> = output.lines().collect();
    assert_eq!(
        lines,
        [
            "b,42,file:///made/entry.js",
            "b,42,file:///made/entry.js",
            "4",
            "true",
            "true",
            "Error: there is no module file:///made/missing.js, which file:///made/entry.js imports",
            "Error: there is no module file:///etc/passwd, which file:///made/entry.js imports",
            "Error: there is no module file:///made/missing.js, which file:///made/fixed.js imports",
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
        assert_eq!(text(body), Err(RunError::Memory(MEMORY)), "{what}");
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
fn the_code_of_a_person_has_only_the_heap_limit_of_the_machine() {
    let limits = Limits::Machine { memory: 256 << 20 };
    let run = |body: &str| {
        let main = format!("export async function run() {{ {body} }}");
        run_with(&main, &[], limits, folders(&[])).map(|(code, _)| code)
    };
    assert_eq!(run("return new Uint8Array(1e9).fill(1)[9]"), Ok(1));
    assert_eq!(run("await new Promise((done) => setTimeout(done, 50)); return 0"), Ok(0));
    // The end of an asynchronous compilation is a task of V8: the run waits for it with no deadline.
    let compile =
        "await WebAssembly.compile(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])); return 0";
    assert_eq!(run(compile), Ok(0));
    let full = run("const all = []; for (;;) all.push({ all })");
    assert!(matches!(full, Err(RunError::Memory(_))), "{full:?}");
}

#[test]
fn a_run_over_its_time_fails_and_the_host_continues() {
    let time = Duration::from_millis(300);
    let limits = Limits::Run { memory: MEMORY, time };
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
        let main = format!("export async function run() {{ {body} }}");
        let ran = run_with(&main, &[], limits, folders(&[])).map(|(code, _)| code);
        assert_eq!(ran, Err(RunError::Time(time)), "{what}");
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
        ("return new Function('return (')", "SyntaxError: Unexpected token '}'"),
        ("const f = () => f(); f()", "RangeError: Maximum call stack size exceeded"),
    ] {
        assert_eq!(message(text(body)), expected, "{body}");
    }
    let handled = "const p = Promise.reject(1); try { await p } catch (e) { return e }";
    assert_eq!(text(handled).as_deref(), Ok("1"));
    let failure = |main| message(run_with(main, &[], LIMITS, folders(&[])).map(|(code, _)| code));
    assert_eq!(failure("export const run = () => 'a'"), "run of main.js gave no exit code");
    assert_eq!(failure("export const other = 1"), "main.js exports no function run");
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
fn the_code_uses_the_host() {
    let main = "export const run = async (args, host) => {
        const { env } = host;
        host.stdout(JSON.stringify([args, env, env.freeMemory()]));
        host.stdout('|');
        host.stdout([await host.readLine(), await host.readLine(), await host.readLine()].join());
        host.stdout(JSON.stringify(host.install('/a', '1.0.0', false)));
        try { host.install('/a', '1.0.0', true) } catch (error) { host.stdout(error.message) }
        console.log('a', 1, { b: [2] }, null, undefined);
        host.stderr('exact');
        console.error(new Error('no').message);
        return 3;
    }";
    let (code, output) = run_with(main, &[], LIMITS, folders(&[])).expect("the run passes");
    assert_eq!(code, 3);
    let env = r#"{"cwd":"/work","home":"/home/a","temp":"/tmp","cores":4,"terminal":true,"variables":{"NAME":"é"}}"#;
    let installed = r#"{"lines":["/a 1.0.0"],"failed":[{"message":"no","code":"install-failed","hint":"do it"}]}this host does not install, install"#;
    let expected = format!(
        "[[\"first\",\"é\"],{env},21474836480]|one,é two,{installed}a 1 {{\"b\":[2]}} null undefined\n"
    );
    assert_eq!(*output.stdout.borrow(), expected);
    assert_eq!(*output.stderr.borrow(), "exactno\n");
}

/// An empty folder of the test `name`, with the folders `in` and `out`.
fn folder(name: &str) -> std::path::PathBuf {
    let folder = Path::new(env!("CARGO_TARGET_TMPDIR")).join("folders").join(name);
    let _ = fs::remove_dir_all(&folder);
    for name in ["in", "out"] {
        fs::create_dir_all(folder.join(name)).expect("the folder is made");
    }
    folder.canonicalize().expect("the folder is there")
}

#[test]
fn the_code_uses_the_files_of_its_folders() {
    use_files("in-folders", |one, two| folders(&[one, two]));
}

#[test]
fn the_code_uses_the_files_of_the_disk() {
    use_files("on-disk", |_, _| Disk);
}

/// Each function of `host.fs`, in the folders `in` and `out` of the test `name`.
fn use_files<F: Files + 'static>(name: &str, files: impl FnOnce(&Path, &Path) -> F) {
    let folder = folder(name);
    let (one, two) = (folder.join("in"), folder.join("out"));
    for (target, link) in [("a/b", "link"), ("none", "dangling"), ("loop", "loop")] {
        symlink(target, one.join(link)).expect("the link is made");
    }
    let body = format!(
        "const {{ fs }} = host;
        const [one, two] = [{one:?}, {two:?}];
        const seen = [];
        fs.mkdir(one + '/a/b');
        fs.mkdir(one + '/a/b');
        fs.writeFile(one + '/a/b/large', new Uint8Array(100000).fill(7));
        fs.writeFile(one + '/a/b/small', new Uint8Array([9, 1, 2, 9]).subarray(1, 3));
        seen.push(fs.readFile(one + '/link/large').length, fs.readFile(one + '/a/../link/small'));
        seen.push(JSON.stringify([fs.readdir(one), fs.readdir(one + '/link')]));
        seen.push(JSON.stringify(['/a/b/small', '/link', '/dangling', '/no', '/a/b/small/no'].map((at) => fs.stat(one + at)?.kind)), fs.stat(one + '/a/b/small').size);
        seen.push(fs.stat(one).kind, fs.realpath(one + '/link/small') === one + '/a/b/small', fs.realpath(one) === one);
        fs.rename(one + '/a/b/small', two + '/moved');
        seen.push(fs.readFile(two + '/moved'), fs.stat(one + '/a/b/small'));
        fs.rm(one + '/link');
        seen.push(fs.stat(one + '/a/b/large').size);
        fs.rm(one + '/a');
        fs.rm(one + '/a');
        seen.push(fs.readdir(one).map((entry) => entry.name));
        return seen.join(' ');"
    );
    let expected = r#"100000 1,2 [[{"name":"a","kind":"folder"},{"name":"dangling","kind":"link"},{"name":"link","kind":"link"},{"name":"loop","kind":"link"}],[{"name":"large","kind":"file"},{"name":"small","kind":"file"}]] ["file","folder",null,null,null] 2 folder true true 1,2  100000 dangling,loop"#;
    assert_eq!(text_in(&body, files(&one, &two)).as_deref(), Ok(expected));
}

#[test]
fn an_error_of_a_file_is_that_of_node() {
    let folder = folder("errors");
    let root = folder.join("in");
    fs::create_dir_all(root.join("a/b")).expect("the folder is made");
    fs::write(root.join("f"), "x").expect("the file is made");
    symlink("loop", root.join("loop")).expect("the link is made");
    let body = format!(
        "const {{ fs }} = host;
        const root = {root:?};
        const none = new Uint8Array();
        const lines = [];
        for (const call of [
            () => fs.readFile(root + '/no'), () => fs.readFile(root + '/a'), () => fs.readFile(root + '/f/x'),
            () => fs.readFile(root + '/loop'),
            () => fs.writeFile(root + '/no/x', none), () => fs.writeFile(root + '/a', none),
            () => fs.readdir(root + '/no'), () => fs.readdir(root + '/f'),
            () => fs.stat(root + '/loop'),
            () => fs.mkdir(root + '/f'), () => fs.mkdir(root + '/f/x/y'),
            () => fs.rename(root + '/no', root + '/y'), () => fs.rename(root + '/a', root + '/a/b/c'),
            () => fs.rename(root + '/f', root + '/a'),
            () => fs.realpath(root + '/no'), () => fs.realpath(root + '/f/x'), () => fs.realpath(root + '/loop'),
        ]) {{
            try {{ call(); lines.push('no error'); }} catch (error) {{
                lines.push(error.code + '|' + error.message.replaceAll(root, ''));
            }}
        }}
        return lines.join('\\n');"
    );
    let expected = [
        "ENOENT|ENOENT: no such file or directory, open '/no'",
        "EISDIR|EISDIR: illegal operation on a directory, read",
        "ENOTDIR|ENOTDIR: not a directory, open '/f/x'",
        "ELOOP|ELOOP: too many symbolic links encountered, open '/loop'",
        "ENOENT|ENOENT: no such file or directory, open '/no/x'",
        "EISDIR|EISDIR: illegal operation on a directory, open '/a'",
        "ENOENT|ENOENT: no such file or directory, scandir '/no'",
        "ENOTDIR|ENOTDIR: not a directory, scandir '/f'",
        "ELOOP|ELOOP: too many symbolic links encountered, stat '/loop'",
        "EEXIST|EEXIST: file already exists, mkdir '/f'",
        "ENOTDIR|ENOTDIR: not a directory, mkdir '/f/x/y'",
        "ENOENT|ENOENT: no such file or directory, rename '/no' -> '/y'",
        "EINVAL|EINVAL: invalid argument, rename '/a' -> '/a/b/c'",
        "EISDIR|EISDIR: illegal operation on a directory, rename '/f' -> '/a'",
        "ENOENT|ENOENT: no such file or directory, lstat '/no'",
        "ENOTDIR|ENOTDIR: not a directory, lstat '/f/x'",
        "ELOOP|ELOOP: too many symbolic links encountered, stat '/loop'",
    ];
    let disk = text_in(&body, Disk).expect("the run passes");
    assert_eq!(disk.lines().collect::<Vec<_>>(), expected);
    let folders = text_in(&body, folders(&[&root])).expect("the run passes");
    assert_eq!(folders.lines().collect::<Vec<_>>(), expected);
}

#[test]
fn the_disk_has_the_links_of_a_repository() {
    let folder = folder("links");
    let (repository, elsewhere) = (folder.join("in"), folder.join("out"));
    fs::create_dir_all(elsewhere.join("kit/lib")).expect("the folder is made");
    fs::write(elsewhere.join("kit/lib/index.js"), "kit").expect("the file is made");
    fs::write(repository.join("theme.js"), "theme").expect("the file is made");
    fs::create_dir(repository.join("node_modules")).expect("the folder is made");
    for (target, link) in [
        (repository.join("theme.js"), "absolute.js"),
        (elsewhere.join("kit"), "node_modules/linked"),
        ("../../out/kit".into(), "node_modules/relative"),
    ] {
        symlink(target, repository.join(link)).expect("the link is made");
    }
    let body = format!(
        "const {{ fs }} = host;
        const [repository, elsewhere] = [{repository:?}, {elsewhere:?}];
        const read = (at) => new TextDecoder().decode(fs.readFile(repository + at));
        return [
            read('/absolute.js'), read('/node_modules/linked/lib/index.js'), read('/node_modules/relative/lib/index.js'),
            fs.readdir(repository + '/node_modules').map((one) => one.kind), fs.readdir(repository + '/node_modules/linked/lib')[0].name,
            fs.realpath(repository + '/absolute.js') === repository + '/theme.js',
            fs.realpath(repository + '/node_modules/linked/lib') === elsewhere + '/kit/lib',
        ].join(' ');"
    );
    let expected = "theme kit kit link,link index.js true true";
    assert_eq!(text_in(&body, Disk).as_deref(), Ok(expected));
}

#[test]
fn the_code_reaches_no_file_outside_its_folders() {
    let folder = folder("outside");
    let (inside, outside) = (folder.join("in"), folder.join("out"));
    let secret = outside.join("secret");
    fs::write(&secret, "secret").expect("the file is made");
    fs::write(inside.join("own"), "own").expect("the file is made");
    fs::create_dir(inside.join("sub")).expect("the folder is made");
    fs::create_dir(folder.join("in-too")).expect("the folder is made");
    fs::write(folder.join("in-too/secret"), "secret").expect("the file is made");
    for (target, link) in [
        (secret.as_path(), "absolute"),
        (Path::new("../out/secret"), "relative"),
        (Path::new("../out"), "folder"),
        (Path::new("../out/new"), "dangling"),
        (Path::new("sub/../../out/secret"), "through"),
    ] {
        symlink(target, inside.join(link)).expect("the link is made");
    }

    let paths = [
        "/etc/passwd".to_owned(),
        "etc/passwd".to_owned(),
        "../out/secret".to_owned(),
        String::new(),
        secret.display().to_string(),
        format!("{}/../out/secret", inside.display()),
        format!("{}/./../out/secret", inside.display()),
        format!("{}-too/secret", inside.display()),
        format!("{}/absolute", inside.display()),
        format!("{}/relative", inside.display()),
        format!("{}/folder/secret", inside.display()),
        format!("{}/folder/../out/secret", inside.display()),
        format!("{}/dangling", inside.display()),
        format!("{}/through", inside.display()),
        format!("/proc/self/root{}", secret.display()),
    ];
    let own = inside.join("own");
    for path in &paths {
        for call in [
            "readFile(path)",
            "writeFile(path, new Uint8Array(1))",
            "readdir(path)",
            "realpath(path)",
            "mkdir(path + '/made')",
            "rename(own, path + '/made')",
            "stat(path)",
            "rm(path + '/../secret')",
        ] {
            let body = format!(
                "const [path, own] = [{path:?}, {own:?}];
                try {{ host.fs.{call} }} catch (error) {{ return error.code }}
                return 'no error'"
            );
            let result = text_in(&body, folders(&[&inside]));
            assert_eq!(result.as_deref(), Ok("EACCES"), "{call} of {path}");
        }
    }
    // A link itself is in the folder: to remove it does not touch its target.
    let body = format!(
        "host.fs.rm({:?}); host.fs.rm({:?})",
        inside.join("folder"),
        inside.join("relative")
    );
    text_in(&body, folders(&[&inside])).expect("the links go");
    let list = |folder: &Path| fs::read_dir(folder).expect("the folder reads").count();
    assert_eq!((list(&outside), list(&inside)), (1, 5));
    assert_eq!(fs::read(&secret).expect("the file is there"), b"secret");
    assert_eq!(fs::read(&own).expect("the file is there"), b"own");
}

/// Writes a scene of one frame, a square, to `path`.
fn write_scene(path: &Path) {
    let mut recording = Recording::default();
    recording.frame(&[square(2.0).set_fill(WHITE, 1.0)]);
    fs::write(path, recording.scene([0.0; 3]).to_bytes()).expect("the scene is written");
}

/// JavaScript: `job(change)` is a job of `draw.pictures` for the scene `in/scene` of `folder`, with 2
/// pictures in `in/drawn`, and the fields of `change`.
fn job_in(folder: &Path) -> String {
    let inside = folder.join("in");
    format!(
        "const inside = {inside:?};
        const page = {{ folder: 'stills', file: 'sheet.png', cols: 2, rows: 1,
            tiles: [{{ name: 'a', frame: 0 }}, {{ name: 'b', frame: 0, embed: {{ lines: ['a clip'] }} }}] }};
        const job = (change) => ({{ scene: inside + '/scene', out: inside + '/drawn', guides: false, page, ...change }});
        const failure = (promise) => promise.then(() => 'no error', (error) =>
            [error instanceof Error, error.code, error.message.replaceAll(inside, '')].join('|'));"
    )
}

#[test]
fn the_host_draws_while_the_code_goes_on() {
    let folder = folder("draw");
    write_scene(&folder.join("in/scene"));
    fs::write(folder.join("in/text"), "no scene").expect("the file is made");
    let body = format!(
        "{}
        const {{ draw, fs }} = host;
        const order = [];
        const drawn = [1, 2, 3].map((n) =>
            draw.pictures(job({{ out: inside + '/' + n }})).then((sheet) => (order.push('drawn'), sheet)));
        order.push('code');
        const sheets = await Promise.all(drawn);
        const png = await draw.firstFrame(fs.readFile(inside + '/scene'));
        return [
            sheets.join().replaceAll(inside, ''), order[0],
            fs.readdir(inside + '/3/stills').map((one) => one.name),
            png instanceof Uint8Array && String(png) === String(fs.readFile(inside + '/3/stills/a.png')),
            await failure(draw.pictures(job({{ scene: inside + '/none' }}))),
            await failure(draw.pictures(job({{ scene: inside }}))),
            await failure(draw.pictures(job({{ out: inside + '/text' }}))),
            await failure(draw.firstFrame(fs.readFile(inside + '/text'))),
            (await failure(draw.pictures(job({{ page: {{ ...page, cols: 100000 }} }})))).split(': ')[0],
            await failure((async () => draw.pictures({{ scene: 1 }}))()),
        ].join('\\n');",
        job_in(&folder)
    );
    let text = text_in(&body, Disk).expect("the run passes");
    assert_eq!(
        text.lines().collect::<Vec<_>>(),
        [
            "/1/stills/sheet.png,/2/stills/sheet.png,/3/stills/sheet.png",
            "code",
            "a.png,b.png,sheet.png",
            "true",
            "true|ENOENT|ENOENT: no such file or directory, open '/none'",
            "true|EISDIR|EISDIR: illegal operation on a directory, read",
            "true|ENOTDIR|ENOTDIR: not a directory, mkdir '/text/stills'",
            "true||the bytes are not an aula scene",
            "true||a defect of aula",
            "true||draw.pictures: invalid type: integer `1`, expected a string at line 1 column 10",
        ]
    );
}

#[test]
fn a_job_reaches_no_file_outside_the_folders() {
    let folder = folder("draw-outside");
    write_scene(&folder.join("in/scene"));
    write_scene(&folder.join("out/scene"));
    symlink("../out", folder.join("in/link")).expect("the link is made");
    fs::create_dir(folder.join("in/drawn")).expect("the folder is made");
    symlink("../../out", folder.join("in/drawn/linked")).expect("the link is made");
    let body = format!(
        "{}
        const outside = inside + '/../out';
        const clip = {{ picture: outside + '/scene', lines: [] }};
        const codes = [];
        for (const change of [
            {{ scene: outside + '/scene' }}, {{ scene: inside + '/link/scene' }}, {{ scene: '/etc/passwd' }},
            {{ out: outside }}, {{ out: inside + '/link' }},
            {{ page: {{ ...page, folder: '../../../out' }} }}, {{ page: {{ ...page, folder: 'linked' }} }},
            {{ page: {{ ...page, folder: '/tmp' }} }},
            {{ page: {{ ...page, file: '../../../out/sheet.png' }} }},
            {{ page: {{ ...page, tiles: [{{ name: '../../../out/a', frame: 0 }}] }} }},
            {{ page: {{ ...page, tiles: [{{ name: 'a', frame: 0, embed: clip }}] }} }},
        ]) codes.push((await failure(host.draw.pictures(job(change)))).split('|')[1]);
        return codes;",
        job_in(&folder)
    );
    let codes = text_in(&body, folders(&[&folder.join("in")])).expect("the run passes");
    let mut expected = ["EACCES"; 11];
    // The link is there, and cap-std does not follow it: it is no folder.
    expected[6] = "EEXIST";
    assert_eq!(codes, expected.join(","));
    assert_eq!(fs::read_dir(folder.join("out")).expect("the folder reads").count(), 1);
}

#[test]
fn the_jobs_stop_when_the_run_ends() {
    let folder = folder("draw-end");
    write_scene(&folder.join("in/scene"));
    let jobs = format!(
        "{}
        for (let n = 0; n < 2000; n++) void host.draw.pictures(job({{ out: inside + '/drawn/' + n }}));",
        job_in(&folder)
    );
    let drawn = || fs::read_dir(folder.join("in/drawn")).map_or(0, Iterator::count);

    assert_eq!(text_in(&jobs, Disk).as_deref(), Ok("undefined"));
    let count = drawn();
    assert!(count < 2000, "{count} jobs ran");

    let time = Duration::from_millis(300);
    let main =
        format!("export async function run(args, host) {{ {jobs} await new Promise(() => {{}}) }}");
    let ran =
        run_with(&main, &[], Limits::Run { memory: MEMORY, time }, Disk).map(|(code, _)| code);
    assert_eq!(ran, Err(RunError::Time(time)));
    let count = drawn();
    assert!(count < 2000, "{count} jobs ran");

    std::thread::sleep(Duration::from_millis(100));
    assert_eq!(drawn(), count, "no job runs after the run");
}

/// JavaScript: `sh(script)` runs a script of the shell, which is ffmpeg in these tests, and `clip(script)`
/// gives it 3 frames of the scene `in/scene` of `folder`.
fn ffmpeg_in(folder: &Path) -> String {
    format!(
        "{}
        const sh = (script) => host.ffmpeg(['-c', script]);
        const clip = (script, change) => host.draw.clip({{ scene: inside + '/scene', out: inside + '/new/a.mp4',
            frames: [0, 0, 0], width: 40, height: 20, captions: [], ffmpeg: ['-c', script], ...change }});
        const json = async (promise) => JSON.stringify(await promise);",
        job_in(folder)
    )
}

/// Runs `body` with the program `ffmpeg` as ffmpeg: the text that it returns.
fn text_with(ffmpeg: Option<&'static str>, body: &str) -> String {
    let main = format!(
        "export async function run(args, host) {{
            host.stdout(await (async () => {{ {body} }})());
            return 0;
        }}"
    );
    let ran = run_with_ffmpeg(ffmpeg, &main, &[], LIMITS, Disk).expect("the run passes");
    ran.1.stdout.take()
}

#[test]
fn ffmpeg_runs_while_the_code_goes_on() {
    let folder = folder("ffmpeg");
    write_scene(&folder.join("in/scene"));
    let ffmpeg = ffmpeg_in(&folder);
    let body = format!(
        "{ffmpeg}
        let order = [];
        const first = sh('echo out; echo err >&2; exit 3').then((ran) => (order.push('ran'), ran));
        order.push('code');
        const both = 'head -c 300000 /dev/zero | tr \\\\0 a';
        return [
            await json(first), order, await json(sh('kill -9 $$')), await json(sh('cat')),
            (await sh(both + '; ' + both + ' >&2')).stderr.length,
            await json(clip('wc -c')), await json(clip('exit 3', {{ frames: Array(1000).fill(0) }})),
            host.fs.readdir(inside + '/new').length,
            await failure(clip('cat', {{ scene: inside + '/none' }})),
            (await failure(clip('cat', {{ captions: [{{ from: 1, to: 2, commands: [1, 9], geometry: [] }}] }}))).split(': ')[0],
            await failure((async () => host.ffmpeg('-i'))()),
        ].join('\\n');"
    );
    assert_eq!(
        text_with(Some("sh"), &body).lines().collect::<Vec<_>>(),
        [
            r#"{"code":3,"signal":null,"stdout":"out\n","stderr":"err\n"}"#,
            "code,ran",
            r#"{"code":null,"signal":"SIGKILL","stdout":"","stderr":""}"#,
            r#"{"code":0,"signal":null,"stdout":"","stderr":""}"#,
            "300000",
            r#"{"code":0,"signal":null,"stdout":"9600\n","stderr":""}"#,
            r#"{"code":3,"signal":null,"stdout":"","stderr":""}"#,
            "0",
            "true|ENOENT|ENOENT: no such file or directory, open '/none'",
            "true||a defect of aula",
            "true||ffmpeg: invalid type: string \"-i\", expected a sequence at line 1 column 4",
        ]
    );

    let both = format!("{ffmpeg} return [await json(sh('')), await json(clip(''))].join();");
    assert_eq!(text_with(Some("aula-no-such-program"), &both), "null,null");
    let both = format!("{ffmpeg} return [await failure(sh('')), await failure(clip(''))].join();");
    let refused = "true||cannot run ffmpeg: permission denied";
    assert_eq!(text_with(None, &both), format!("{refused},{refused}"));
}

#[test]
fn ffmpeg_ends_when_the_run_ends() {
    let folder = folder("ffmpeg-end");
    write_scene(&folder.join("in/scene"));
    let ffmpeg = ffmpeg_in(&folder);
    // `sleep` does not read its input: the pipe of the frames is full.
    for (name, end) in [
        ("returns", "return 0;"),
        ("throws", "throw new Error('no');"),
        ("waits", "await new Promise(() => {});"),
    ] {
        let main = format!(
            "export async function run(args, host) {{
                {ffmpeg}
                const many = {{ frames: Array(100000).fill(0) }};
                const script = (n) => `echo $$ > '${{inside}}/{name}-${{n}}'; exec sleep 600`;
                void sh(script(0));
                void clip(script(1), many);
                while (host.fs.readdir(inside).filter((one) => one.name.startsWith('{name}')).length < 2)
                    await new Promise((done) => setTimeout(done, 5));
                {end}
            }}"
        );
        let start = Instant::now();
        let time = Duration::from_secs(2);
        let ran =
            run_with_ffmpeg(Some("sh"), &main, &[], Limits::Run { memory: MEMORY, time }, Disk)
                .map(|(code, _)| code);
        assert_eq!(ran.is_ok(), name == "returns", "{ran:?}");
        assert!(start.elapsed() < Duration::from_secs(8), "the run waits for ffmpeg");
        for n in 0..2 {
            let id = fs::read_to_string(folder.join(format!("in/{name}-{n}"))).expect("it started");
            let sent = Command::new("kill").args(["-0", id.trim()]).output().expect("kill runs");
            assert!(!sent.status.success(), "{name}: the process {n} is there after the run");
        }
    }
}

#[test]
fn the_renderer_has_one_name() {
    let body = "const names = [await host.draw.renderer(), await host.draw.renderer()];
        return [names[0].length, String(names[0]) === String(names[1])];";
    assert_eq!(text(body).as_deref(), Ok("32,true"));
}
